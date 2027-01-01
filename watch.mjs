import {t, relevant, snapshot, markOverlaps} from "./state.mjs";

const ID = "spell-watch-cz";
const openCards = new WeakMap();
const deletedMessages = new WeakSet();
const byContent = new WeakMap();
const byControl = new WeakMap();
const mounts = new Set();
let panel, opening, frame;

// A detached chat fragment can be inserted several frames after the render hook.
function* liveMounts({includeDetached = false} = {}) {
  for (const ref of mounts) {
    const content = ref.deref();
    if (!content || !byContent.has(content)) mounts.delete(ref);
    else if (includeDetached || content.isConnected) yield byContent.get(content);
  }
}

function node(tag, classes, text) {
  const el = document.createElement(tag);
  if (classes) el.className = classes;
  if (text != null) el.textContent = text;
  return el;
}

function icon(name) {
  const el = node("i", "fa-solid fa-fw fa-" + name);
  el.setAttribute("aria-hidden", "true");
  return el;
}

function control(name, symbol, action) {
  const button = node("button", "labelled");
  button.type = "button";
  button.append(icon(symbol), node("span", "", name));
  // No data-action: dnd5e owns action dispatch on the surrounding card.
  button.addEventListener("click", event => {
    event.stopPropagation();
    action(button);
  });
  return button;
}

function read(message) {
  try {
    return snapshot(message, game.user, uuid => fromUuidSync(uuid, {strict: false}));
  } catch {
    // An unavailable document must never leave old information visible.
    return undefined;
  }
}

const symbols = {ok: "check", fail: "xmark", wait: "hourglass-half", neutral: "dice-d20"};

function renderRows(card) {
  const body = node("div", "sw-body");
  if (card.concentration) {
    const focus = node("div", "sw-focus");
    focus.append(icon("bullseye"), node("span", "", t("Concentration") + " · " + card.concentration.note));
    body.append(focus);
  }
  if (card.mixed && card.pending) body.append(node("p", "sw-warning", t("Mixed")));
  if (!card.rows.length && !card.concentration) body.append(node("p", "sw-note", t("NoTargets")));
  const rows = node("ul", "unlist sw-rows");
  for (const row of card.rows) {
    const box = node("li", "sw-row");
    const line = node("div", "sw-line");
    line.append(node("strong", "sw-name", row.name));
    if (row.save) {
      const status = node("span", "sw-result");
      status.append(icon(symbols[row.save.tone]), node("span", "", row.save.label));
      line.append(status);
    }
    box.append(line);
    if (row.overlap) box.append(node("p", "sw-warning", t("Overlap")));
    if (row.save?.repeat && game.user.isGM) box.append(node("p", "sw-warning", t("Repeat")));
    if (!row.effects.length && !row.missing && !row.save?.pending) box.append(node("p", "sw-note", t("None")));
    for (const fx of row.effects) {
      const entry = node("div", "sw-effect");
      const label = node("span");
      label.append(node(fx.live ? "strong" : "s", "", fx.name), " · " + fx.note);
      entry.append(icon(fx.live ? "clock" : "circle-minus"), label);
      box.append(entry);
    }
    if (row.shared && row.effects.length && game.user.isGM) box.append(node("p", "sw-note", t("Shared")));
    rows.append(box);
  }
  if (rows.childElementCount) body.append(rows);
  return body;
}

function counts(card) {
  const active = t("Count", {count: card.active});
  return card.pending ? active + " · " + t("Pending", {count: card.pending}) : active;
}

function draw(mount, card) {
  const {root, message} = mount;
  if (!card) {
    root.hidden = true;
    root.replaceChildren();
    mount.last = undefined;
    return;
  }
  const signature = JSON.stringify(card);
  if (signature === mount.last) return;
  mount.last = signature;
  root.hidden = false;
  if (!root.childElementCount) {
    const controls = node("div", "sw-controls");
    const expand = control("", "caret-down", button => {
      openCards.set(message, button.getAttribute("aria-expanded") !== "true");
      updateExpanded(mount);
    });
    expand.classList.add("sw-toggle");
    const show = control(t("Title"), "hourglass-half", showPanel);
    show.setAttribute("aria-haspopup", "dialog");
    byControl.set(expand, mount);
    byControl.set(show, mount);
    controls.append(expand, show);
    root.append(controls, node("div", "sw-body"));
  }
  root.querySelector(".sw-toggle span").textContent = counts(card);
  root.querySelector(".sw-body").replaceWith(renderRows(card));
  updateExpanded(mount);
}

function updateExpanded({message, root}) {
  const expanded = openCards.get(message) ?? true;
  const button = root.querySelector(".sw-toggle");
  button.setAttribute("aria-expanded", String(expanded));
  root.querySelector(".sw-body").hidden = !expanded;
}

function currentTrigger(trigger) {
  if (trigger?.isConnected) return trigger;
  const source = byControl.get(trigger);
  if (!source?.element.isConnected) return;
  // A message can appear in several places. Only follow a redraw inside its original card.
  const content = source.element.querySelector(".message-content");
  const current = byContent.get(content);
  if (!current || current.element !== source.element || current.message !== source.message) return;
  if (!current.root.isConnected || current.root.hidden || current.root.ownerDocument !== trigger.ownerDocument) return;
  return current.root.querySelector(trigger.matches(".sw-toggle") ? ".sw-toggle" : '[aria-haspopup="dialog"]');
}

// Foundry owns the window frame, placement, resizing, minimize/restore and close control.
// This small read-only list shares its DOM renderer and permission checks with chat.
class SpellWatchWindow extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: ID + "-window",
    classes: ["spell-watch-window"],
    window: {
      title: "SpellWatch.Title", icon: "fa-solid fa-hourglass-half",
      frame: true, minimizable: true, resizable: true, contentClasses: ["sw-content"]
    },
    position: {width: 360, height: 340}
  };

  async _renderHTML() {
    const list = node("section", "sw-surface sw-list");
    list.setAttribute("aria-label", t("Title"));
    list.tabIndex = 0;
    list.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.stopPropagation();
        void this.close();
      }
    });
    return list;
  }

  _replaceHTML(list, content) {
    const top = this.list?.scrollTop ?? 0;
    const hadFocus = this.list?.matches(":focus");
    content.replaceChildren(list);
    this.list = list;
    this.last = undefined;
    refresh();
    list.scrollTop = top;
    if (hadFocus) list.focus({preventScroll: true});
  }

  updateList(cards) {
    if (!this.list) return;
    const current = cards.filter(c => c.active || c.pending || c.concentration?.live);
    const signature = JSON.stringify(current);
    if (this.last === signature) return;
    const items = [];
    for (const card of current) {
      const item = node("article", "sw-entry");
      const heading = node("div", "sw-line sw-heading");
      heading.append(node("strong", "sw-name", card.title), node("span", "", counts(card)));
      item.append(heading, renderRows(card));
      items.push(item);
    }
    if (!items.length) items.push(node("p", "sw-note", t("Empty")));
    const top = this.list.scrollTop;
    this.list.replaceChildren(...items);
    this.list.scrollTop = top;
    this.last = signature;
  }

  _onClose(options) {
    super._onClose(options);
    this.list = this.last = undefined;
    if (panel === this) {
      panel = undefined;
      // A background close must leave focus on the control the user moved to.
      const doc = this.trigger?.ownerDocument ?? document;
      const active = doc.activeElement;
      if (!active?.isConnected || active === doc.body || this.element?.contains(active)) {
        currentTrigger(this.trigger)?.focus({preventScroll: true});
      }
      schedule();
    }
    this.trigger = undefined;
  }
}

async function showPanel(trigger) {
  if (opening) return;
  const app = panel ??= new SpellWatchWindow({
    position: {width: Math.min(360, window.innerWidth - 20), height: Math.min(340, window.innerHeight - 24)}
  });
  app.trigger = trigger ?? document.activeElement;
  try {
    if (!app.rendered) {
      opening = app.render({force: true});
      await opening;
    }
    if (panel !== app) return;
    if (app.minimized) await app.maximize();
    if (panel !== app) return;
    app.bringToFront();
    app.list?.focus({preventScroll: true});
  } finally {
    opening = undefined;
  }
}

function refresh() {
  const cache = new Map();
  function get(message) {
    if (!cache.has(message)) cache.set(message, read(message));
    return cache.get(message);
  }
  for (const mount of liveMounts()) get(mount.message);
  if (panel?.list) {
    for (const message of game.messages.contents) if (relevant(message)) get(message);
  }
  const cards = [...cache.values()].filter(Boolean);
  if (game.user.isGM) markOverlaps(cards);
  for (const mount of liveMounts()) draw(mount, get(mount.message));
  panel?.updateList(cards);
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; refresh(); });
}

function unmount(mount) {
  mount.root.remove();
  mounts.delete(mount.ref);
  byContent.delete(mount.content);
}

function attach(message, element) {
  // An async render can finish after deletion, even on a fragment now used by another card.
  if (deletedMessages.has(message)) return;
  const content = element.querySelector(".message-content");
  if (!content) return;
  const old = byContent.get(content);
  if (old) unmount(old);
  if (!relevant(message)) return;
  const root = node("section", "spell-watch-cz sw-surface");
  root.setAttribute("aria-label", t("Card"));
  const mount = {message, element, content, root, ref: new WeakRef(content)};
  content.append(root);
  mounts.add(mount.ref);
  byContent.set(content, mount);
  draw(mount, read(message));
  schedule();
}

Hooks.once("init", () => {
  if (game.system.id !== "dnd5e") return;
  game.keybindings.register(ID, "toggle", {
    name: "SpellWatch.Toggle",
    editable: [],
    onDown: () => {
      if (!opening) {
        if (panel?.rendered && !panel.minimized) void panel.close();
        else void showPanel();
      }
      return true;
    }
  });
  // Install session hooks once. The panel does not register global listeners.
  Hooks.on("dnd5e.renderChatMessage", attach);
  for (const type of ["ActiveEffect", "Actor", "Token", "ChatMessage", "Combat", "Combatant"]) {
    for (const action of ["create", "update", "delete"]) Hooks.on(action + type, schedule);
  }
  Hooks.on("deleteChatMessage", message => {
    deletedMessages.add(message);
    // A card can be deleted between rendering and insertion into chat.
    for (const mount of liveMounts({includeDetached: true})) {
      if (mount.message === message) unmount(mount);
    }
  });
  for (const hook of ["ready", "canvasReady", "updateWorldTime", "updateUser", "updateSetting",
    "combatTurn", "combatRound", "dnd5e.endConcentration"]) Hooks.on(hook, schedule);
});

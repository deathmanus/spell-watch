// Offline contract fixture shared by the preview and the manifest test.
// No Foundry code, game data, network requests or document mutations by the module.
(() => {
  const listeners = {};
  window.Hooks = {
    on(name, fn) { (listeners[name] ??= []).push(fn); },
    once(name, fn) {
      const first = (...args) => { listeners[name] = listeners[name].filter(f => f !== first); fn(...args); };
      this.on(name, first);
    }
  };
  window.fire = (event, ...args) => { for (const f of listeners[event] ?? []) f(...args); };
  window.hookCount = () => Object.values(listeners).flat().length;

  const docs = new Map();
  window.fromUuidSync = uuid => docs.get(uuid);
  class Effects extends Map { [Symbol.iterator]() { return this.values(); } }
  function token(id, name, pc) {
    const uuid = "Scene.demo.Token." + id;
    const actor = {uuid: "Actor." + id, type: pc ? "character" : "npc", isOwner: pc, hasPlayerOwner: pc,
      testUserPermission(user, level) { return level === "OWNER" && user.id === id; }, effects: new Effects()};
    const t = {name, uuid, actor};
    docs.set(uuid, t);
    return t;
  }
  window.hero = token("hero", "Elin", true);
  window.npc = token("npc", "Guard", false);
  window.ally = token("friend", "Scout", false);
  window.targets = [hero, npc, ally];
  window.owner = {id: "hero", isGM: false, character: hero.actor};
  window.gm = {id: "gm", isGM: true};
  window.game = {
    system: {id: "dnd5e"}, user: gm, messages: {contents: []},
    keybindings: {register(id, action, config) { window.binding = config; }},
    i18n: {
      localize(key) {
        const value = key.split(".").reduce((obj, part) => obj?.[part], window.dictionary);
        if (typeof value !== "string") throw new Error("Missing key " + key);
        return value;
      },
      format(key, data) { return this.localize(key).replace(/{(\w+)}/g, (_, k) => data[k]); }
    }
  };
  class ApplicationV2 {
    rendered = false;
    minimized = false;
    constructor({position} = {}) {
      const defaults = this.constructor.DEFAULT_OPTIONS;
      this.options = {...defaults, position: {...defaults.position, ...position}};
    }
    async render({force} = {}) {
      if (!force && !this.rendered) return this;
      const {id, classes, window: settings, position} = this.options;
      if (!this.rendered) {
        const el = this.element = document.createElement("section");
        el.setAttribute("role", "dialog");
        el.id = id;
        el.classList.add("application", ...classes);
        el.style.width = position.width + "px";
        el.style.height = position.height + "px";
        el.innerHTML = '<header class="window-header"><span></span><button class="min" aria-label="Minimize">−</button><button class="close" aria-label="Close">×</button></header><div class="window-content"></div>';
        const title = game.i18n.localize(settings.title);
        el.setAttribute("aria-label", title);
        el.querySelector("span").textContent = title;
        this.content = el.querySelector(".window-content");
        this.content.classList.add(...settings.contentClasses);
        const toggle = () => this.minimized ? this.maximize() : this.minimize();
        el.querySelector(".min").onclick = toggle;
        el.querySelector(".window-header span").ondblclick = toggle;
        el.querySelector(".close").onclick = () => this.close();
        document.body.append(el);
        window.lastApp = this;
      }
      this._replaceHTML(await this._renderHTML({}, {}), this.content, {});
      this.rendered = true;
      return this;
    }
    async minimize() {
      this.minimized = true;
      this.element.classList.add("minimized");
      this.content.hidden = true;
      this.element.querySelector(".min").setAttribute("aria-label", "Restore");
    }
    async maximize() {
      this.minimized = false;
      this.element.classList.remove("minimized");
      this.content.hidden = false;
      this.element.querySelector(".min").setAttribute("aria-label", "Minimize");
    }
    bringToFront() { this.element.style.zIndex = "5"; }
    async close() {
      this.element.remove();
      this.rendered = false;
      this._onClose({});
    }
    _onClose() {}
  }
  window.foundry = {applications: {api: {ApplicationV2}}};
  window.cast = function(id) {
    const records = {};
    for (const t of targets) records[t.uuid.split(".").at(-1)] = {uuid: t.uuid, targets: true, failedSave: true};
    const m = {id, type: "usage", visible: true, isContentVisible: true, uuid: "ChatMessage." + id,
      system: {item: {type: "spell", name: "Mist Echo"}, activity: {type: "save"},
        targets: targets.map(t => ({token: t.uuid, actor: t.actor.uuid})),
        buttons: [{action: "rollSave", dataset: {ability: "wis", dc: 14}}],
        midi: {progress: {}, records: {demo: records}}},
      results: [], getAssociatedRolls(kind) { return kind === "save" ? this.results : []; },
      getAssociatedActor() { return hero.actor; }};
    game.messages.contents.push(m);
    return m;
  };
  window.fx = (name, origin, changes = {}) => ({name, active: true, system: {origin: {message: origin}},
    duration: {value: 2, remaining: 2, units: "rounds", expiry: "roundEnd"}, ...changes});
  window.m = cast("cast1");
  window.records = m.system.midi.records.demo;
  window.paint = () => fire("dnd5e.renderChatMessage", m, document.getElementById("card"));
})();

// Run only with trusted source trees. Test DAE's prepared writes, not Foundry persistence.
import assert from "node:assert/strict";
import {stripTypeScriptTypes} from "node:module";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import vm from "node:vm";
import "./i18n.mjs";
import {snapshot} from "../state.mjs";

const ref = process.env.REF_DIR ?? "../ref";
const read = file => readFileSync(join(ref,"dae-14.6.14",file),"utf8");
assert.equal(JSON.parse(read("package/module.json")).version,"14.6.14");
const dae = read("src/module/dae.ts");
const gm = read("src/module/GMAction.ts");
function extract(text, start, end = "\n}\n") {
  const i = text.indexOf(start), j = text.indexOf(end, i);
  assert(i >= 0 && j > i, start);
  return text.slice(i, j + end.length).replace(/^export /,"");
}
const source = [
  ...["export async function doActivityEffects(", "function recordOrigin(", "function recordSourceEffect(",
    "export async function applyActivityEffects("].map(name=>extract(dae,name)),
  extract(gm,"export async function applyActiveEffects("), extract(gm,"function dependsOnOrigin("),
  extract(gm,"const dnd5eToFoundryUnits:", "\n};"),
  "({doActivityEffects,applyActiveEffects})"
].join("\n");

const store = new Map(), writes = [], remote = [];
class Actor {
  constructor(id,owned) {
    this.uuid = "Actor." + id;
    this.isOwner = owned;
    this.effects = [];
    store.set(this.uuid,this);
  }
  getRollData(){return {};}
  async createEmbeddedDocuments(type,items) {
    assert.equal(type,"ActiveEffect");
    writes.push(this.uuid);
    for (const item of items) this.effects.push({...item, active:!item.disabled});
  }
}
class ActiveEffect {}
class TokenDocument {
  constructor(id,actor) { this.name=id; this.uuid="Scene.scene.Token."+id; this.actor=actor; store.set(this.uuid,this); }
}
const get = id=> store.get(id);
const foundry = {
  canvas:{placeables:{Token:class{}}},
  utils:{
    duplicate:structuredClone, mergeObject:Object.assign,
    parseUuid:uuid=>({type:uuid.split(".").at(-2)}),
    getProperty:(o,path)=>path.split(".").reduce((v,k)=>v?.[k],o),
    setProperty:(o,path,value)=>{const a=path.split("."), k=a.pop();a.reduce((p,k)=>p[k]??={},o)[k]=value;}
  }
};
const game={user:{id:"player"}};
const ctx = vm.createContext({Actor, ActiveEffect, TokenDocument, game, foundry, CONFIG:{Item:{documentClass:class{}}},
  fromUuidSync:get, fromUuid:async id=>get(id), getTokenDocument:()=>null,getToken:()=>null,
  allMacroEffects:[], isRegisteredMacroKey:()=>false, evaluatedAtApplication:()=>false,
  usesLegacyApplication:()=>false, recordApplicationData(){},fillItemRefsWithoutCard(){},fillWorkflowRefs(){},
  daeSystemClass:{addDAEMetaData(){}},debug(){},warn(){},debugEnabled:0,
  socketlibSocket:{async executeAsGM(action,payload) {
    assert.equal(action,"applyActiveEffects");
    remote.push(...payload.targetList);
    return api.applyActiveEffects(payload);
  }}
});
const api=vm.runInContext(stripTypeScriptTypes(source),ctx,{timeout:2500});
const caster = new Actor("caster",true);
const focus="Actor.caster.ActiveEffect.focus";
store.set(focus,Object.assign(new ActiveEffect(),{parent:caster}));
const item={uuid:caster.uuid+".Item.mist",getRollData:()=>({})};
const message={type:"usage",visible:true,isContentVisible:true,uuid:"ChatMessage.cast1",system:{activity:{type:"save"}}};
for (const [given, own, units, expiry] of [
  [{value:2,units:"round",expiry:"roundEnd"},{},"rounds","roundEnd"],
  [{value:1,units:"minute"},{},"minutes",undefined],
  [{value:2,units:"round"},{expiry:"targetEnd"},undefined,"targetEnd"],
  [{value:1,units:"minute"},{value:0,units:"rounds",expiry:"roundEnd"},"rounds","roundEnd"]
]) {
  const enemy=new TokenDocument("enemy",new Actor("enemy",false));
  const pc=new TokenDocument("hero",new Actor("hero",true));
  const uuid=item.uuid+".ActiveEffect.dusk";
  const profile={_id:"dusk",relativeUUID:".ActiveEffect.dusk",getEffect:()=>({uuid,toObject:()=>({
    name:"Mist",system:{origin:{},changes:[]},duration:{...own},flags:{}
  })})};
  const activity={item,uuid:item.uuid+".Activity.save",effects:[profile],duration:given};
  remote.length=writes.length=0;
  await api.doActivityEffects(activity,true,[pc,enemy],[uuid],{itemCardUuid:message.uuid,concentrationUuid:focus});
  assert.deepEqual(remote,["Actor.enemy"]);
  assert.deepEqual(writes,["Actor.enemy","Actor.hero"]);
  for (const token of [pc,enemy]) {
    const [e]=token.actor.effects;
    assert.equal(e.system.origin.message,message.uuid);
    assert.equal(e.flags.dnd5e.dependentOn,focus);
    assert.equal(e.duration.units,units);
    assert.equal(e.duration.expiry,expiry);
    assert.equal(e.duration.value,own.value ?? (own.expiry ? undefined : given.value));
  }
  message.system.targets=[pc,enemy].map(t=>({token:t.uuid,actor:t.actor.uuid}));
  assert.equal(snapshot(message,{isGM:true},get).active,2);
  console.log("PASS DAE routes owner locally and NPC via GM, assigns message origin and focus, duration",enemy.actor.effects[0].duration);
}

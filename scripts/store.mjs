/** Saves one adventure. Its whole progress is a flag on each of its scenes, written in one request together with walls, tiles and lights.
 *  Before writing: right GM, newest revision, nobody in the way, no change by hand. After writing: checked, and put back if it failed. */
import {ID, ORDER, R} from "./config.mjs";
const COLL = {Wall: "walls", Tile: "tiles", Light: "lights"}, DOC = {Wall: "Wall", Tile: "Tile", Light: "AmbientLight"}, LOCK_MS = 15000;
export const layout = await fetch(`modules/${ID}/data/layout.json`).then(r => r.json());
const get = (o, path) => path.split(".").reduce((v, k) => v?.[k], o), flag = k => `flags.${ID}.${k}`, wait = ms => new Promise(r => setTimeout(r, ms));
const same = (a, b) => { a ??= null; b ??= null; return typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-3 : String(a) === String(b); };
const fresh = v => v && typeof v === "object" ? foundry.data.operators.ForcedReplacement.create(v) : v;
const fail = m => { throw new Error(m); };
export const mayAct = () => game.user.isGM && !!game.users.activeGM?.isSelf;
export const keyOf = scene => scene?.getFlag(ID, "key") ?? null;
export const advOf = scene => scene?.getFlag(ID, "adv") ?? null;
/** All scenes of an adventure, in play order. */
export const scenesOf = adv => adv ? game.scenes.contents.filter(s => advOf(s) === adv && keyOf(s)).sort((a, b) => ORDER.indexOf(keyOf(a)) - ORDER.indexOf(keyOf(b))) : [];
export const adventures = () => [...new Set(game.scenes.contents.map(advOf).filter(Boolean))];
/** Newest progress on any of the scenes. */
export const stateOf = scene => scenesOf(advOf(scene)).map(s => s.getFlag(ID, "state")).filter(Boolean).reduce((a, b) => !a || b.n > a.n ? b : a, null);
export const undoOf = scene => { const u = scene?.getFlag(ID, "undo"), s = stateOf(scene); return u && s && u.n === s.n ? u.state : null; };

/** Squares a token covers, large ones with their whole body. */
export function covers(scene, token) {
  const z = scene.grid.size, {sceneX, sceneY} = scene.dimensions, s = token._source, x0 = (s.x - sceneX) / z, y0 = (s.y - sceneY) / z, o = [];
  for (let x = Math.floor(x0 + .05); x < x0 + s.width - .05; x++) for (let y = Math.floor(y0 + .05); y < y0 + s.height - .05; y++) o.push(`${x},${y}`);
  return o;
}
export function standing(scene, cells, skip = null) { const set = new Set(cells.map(c => c.join())); return scene.tokens.contents.filter(t => !(skip && t.getFlag(ID, "npc") === skip) && covers(scene, t).some(c => set.has(c))).map(t => t.name || "A token"); }
/** Nera's own marker may stay on her ledge: she is above the water there and waits for the party. */
export const at = scene => zone => standing(scene, layout[keyOf(scene)]?.zones[zone] ?? [], zone === "ledge" ? "nera" : null);

/** What each part must be, as real field values. */
function want(scene, state) {
  const k = keyOf(scene), out = {}, z = 128;
  for (const [part, set] of Object.entries(R.looks[k](state))) { const o = {...set}; if ("texture.src" in o) o["texture.src"] = `modules/${ID}/maps/${k}/${o["texture.src"]}.webp`; if ("x" in o) { o.x = Math.round(o.x * z); o.y = Math.round(o.y * z); } out[part] = o; }
  return out;
}
function find(scene, part) {
  if (part === "Scene") return scene;
  const l = scene[COLL[part.split(":")[0]]].contents.filter(d => d.getFlag(ID, "part") === part);
  return l.length === 1 ? l[0] : fail(`"${part.split(":")[1]}" is ${l.length ? "there twice" : "missing"} in ${scene.name}. Play it by hand with the state table, or make a fresh copy of the adventure.`);
}
/** Parts that were changed by hand since the last step. */
export function altered(scene, state) {
  const o = []; for (const [part, set] of Object.entries(want(scene, state))) { let d; try { d = find(scene, part).toObject(); } catch (e) { o.push(e.message); continue; } if (Object.entries(set).some(([p, v]) => !same(get(d, p), v))) o.push(part === "Scene" ? "scene darkness or weather" : part.split(":")[1]); }
  return o;
}
/** Changes on every scene from what is there now to a state. */
function diff(list, state) {
  const o = []; for (const scene of list) for (const [part, set] of Object.entries(want(scene, state))) { const doc = find(scene, part), d = doc.toObject(), before = {}, after = {}; for (const [p, v] of Object.entries(set)) if (!same(get(d, p), v)) { before[p] = get(d, p) ?? null; after[p] = v; } if (Object.keys(after).length) o.push({scene, type: part.split(":")[0], id: doc.id, before, after}); }
  return o;
}
async function write(list, changes, side, flags) {
  const ops = []; for (const scene of list) for (const type of Object.keys(DOC)) { const u = changes.filter(c => c.scene === scene && c.type === type).map(c => ({_id: c.id, ...c[side]})); if (u.length) ops.push({action: "update", documentName: DOC[type], updates: u, parent: scene}); }
  ops.push({action: "update", documentName: "Scene", updates: list.map(scene => ({_id: scene.id, ...Object.assign({}, ...changes.filter(c => c.scene === scene && c.type === "Scene").map(c => c[side])), ...flags(scene)}))});
  await foundry.documents.modifyBatch(ops);
}
const holds = (changes, side) => changes.every(c => { const d = (c.type === "Scene" ? c.scene : c.scene[COLL[c.type]].get(c.id))?.toObject(); return d && Object.entries(c[side]).every(([p, v]) => same(get(d, p), v)); });
let busy = false;
export const broken = new Set();
/** make(state) returns the next state or throws. n is the revision the GM was looking at. */
export async function commit(scene, n, make, {force = false, undo = true, all = false, text = "", cue = null} = {}) {
  if (!mayAct()) fail("Only the active GM can do this."); if (busy) fail("A change is already running."); busy = true;
  try {
    const list = scenesOf(advOf(scene)), k = keyOf(scene);
    const plan = () => {
      const s = stateOf(scene) ?? fail("This scene has no progress saved in it."); if (n != null && n !== s.n) fail("The mine has moved on since you looked. Look again.");
      if (broken.has(advOf(scene)) && !force) fail("The last change could not be put back. Use Repair first.");
      const t = make(foundry.utils.deepClone(s)); t.n = s.n + 1; t.log = [...s.log, ...text ? [{n: t.n, k, t: typeof text === "function" ? text(s) : text, c: typeof cue === "function" ? cue(s) : cue}] : []].slice(-40);
      const touched = list.filter(x => all || x === scene || JSON.stringify(R.looks[keyOf(x)](s)) !== JSON.stringify(R.looks[keyOf(x)](t)));
      if (!force) { const h = touched.flatMap(x => altered(x, s).map(p => x === scene ? p : `${p} (${x.name})`)); if (h.length) fail(`Changed by hand: ${h.join(", ")}. Use Repair to bring the scene back in step.`); }
      return {s, t, changes: diff(touched, t)};
    };
    plan(); const door = list[0], held = door.getFlag(ID, "lock"); if (held && Math.abs(Date.now() - held.at) < LOCK_MS) fail("Another change is running. Try again in a moment.");
    const id = foundry.utils.randomID(); await door.update({[flag("lock")]: {id, at: Date.now()}}); await wait(150); if (door.getFlag(ID, "lock")?.id !== id) fail("Another window started a change first. Nothing was changed here.");
    let p; try { p = plan(); } catch (e) { await door.update({[flag("lock")]: null}); throw e; }
    const old = new Map(list.map(x => [x, {state: x.getFlag(ID, "state") ?? null, undo: x.getFlag(ID, "undo") ?? null}]));
    try {
      await write(list, p.changes, "after", x => ({[flag("state")]: fresh(p.t), [flag("undo")]: x === scene && undo ? fresh({n: p.t.n, state: {...p.s, log: []}}) : null, [flag("lock")]: null}));
      if (!holds(p.changes, "after") || list.some(x => x.getFlag(ID, "state")?.n !== p.t.n)) throw new Error("not every change was taken");
      broken.delete(advOf(scene));
    } catch (error) {
      console.error(`${ID} | change failed, putting it back`, error);
      try { await write(list, p.changes, "before", x => ({[flag("state")]: fresh(old.get(x).state), [flag("undo")]: fresh(old.get(x).undo), [flag("lock")]: null})); if (!holds(p.changes, "before")) throw new Error("not restored"); }
      catch (second) { console.error(`${ID} | could not put it back`, second); broken.add(advOf(scene)); fail("The change failed and could not be put back. The encounter is paused. Use Repair."); }
      fail(`The change failed. The mine is as it was. (${error.message})`);
    }
    return p.t;
  } finally { busy = false; }
}
const safe = (scene, s, t) => { for (const x of scenesOf(advOf(scene))) { const h = R.danger[keyOf(x)]?.(s, t, at(x)) ?? []; if (h.length) fail(`${h.join(" ")} Move them first.`); } return t; };
export const act = (scene, n, id, arg) => { const k = keyOf(scene), a = R.acts[id]; return commit(scene, n, s => R.step(R, id, s, k, at(scene), arg), {text: s => R.label(a, s, k), cue: a.cue ?? null}); };
export const undo = (scene, n) => commit(scene, n, s => safe(scene, s, undoOf(scene) ?? fail("There is nothing to undo.")), {text: "Undo"});
export const reset = (scene, n) => commit(scene, n, s => safe(scene, s, R.resets[keyOf(scene)](s)), {text: "Encounter reset"});
export const repair = scene => commit(scene, null, s => s, {force: true, undo: false, all: true, text: "Repair"});
export const load = (scene, state) => commit(scene, null, s => safe(scene, s, foundry.utils.deepClone(state)), {force: true, all: true, text: "Save loaded"});
/** A line on every screen, for example before the water rises. */
export const tell = (scene, text) => mayAct() ? scene.update({[flag("notice")]: {id: foundry.utils.randomID(), text}}) : null;

/** Opens a scene for this GM. Foundry refuses while another scene is still loading, for example the one it opens by itself in an empty world. */
export async function open(s) { for (let i = 0; canvas.loading && i < 200; i++) await new Promise(r => setTimeout(r, 100)); if (s && !s.isView) await s.view(); }

let making = false;
/** Adds the scenes that are missing. A second copy gets its own adventure number and its own progress. */
export async function create(state, {copy = false, adv = null} = {}) {
  if (!game.user.isGM || making) return null; making = true; const made = [];
  try {
    const have = copy ? null : adv ?? adventures()[0] ?? null, there = scenesOf(have), first = there[0]; if (there.length === ORDER.length) return there[0];
    const id = have ?? foundry.utils.randomID(), s = first ? stateOf(first) : state, data = await fetch(`modules/${ID}/data/scenes.json`).then(r => r.json()), pages = await fetch(`modules/${ID}/data/journal.json`).then(r => r.json());
    const no = adventures().length + (have ? 0 : 1), more = no > 1 && !have ? ` ${no}` : "", F = foundry.documents;
    let folder = first?.folder ?? null; if (!first) { folder = await F.Folder.create({name: pages.folder + more, type: "Scene", flags: {[ID]: {adv: id}}}); made.push(folder); }
    let journal = game.journal.find(j => j.getFlag(ID, "adv") === id && j.getFlag(ID, "start")); if (!journal) { const l = await F.JournalEntry.createDocuments(pages.entries.map(e => ({...e, name: e.name + more, flags: {[ID]: {adv: id, start: !!e.start}}}))); made.push(...l); journal = l[0]; for (const e of pages.entries) delete e.start; }
    const docs = data.filter(d => !there.some(x => keyOf(x) === d.flags[ID].key)).map(d => {
      const k = d.flags[ID].key, look = R.looks[k](s); d.name += more; d.folder = folder?.id ?? null; d.journal = journal?.id ?? null; for (const x of d.notes ?? []) x.entryId = journal?.id ?? null; d.flags[ID] = {key: k, adv: id, state: s, undo: null, lock: null, notice: null}; d.sort = ORDER.indexOf(k) * 100;
      for (const t of d.tokens ?? []) { const n = t.flags?.[ID]?.npc, i = ["nera", "ivo"].indexOf(n); if (i >= 0 && s[n]) [t.x, t.y] = [(25 + 2 * i) * 128, 3 * 128]; }  // who is safe already rests by the bunks
      const put = (o, set) => { for (const [p, v] of Object.entries(set)) foundry.utils.setProperty(o, p, p === "texture.src" ? `modules/${ID}/maps/${k}/${v}.webp` : p === "x" || p === "y" ? Math.round(v * 128) : v); };
      for (const [part, set] of Object.entries(look)) part === "Scene" ? put(d, set) : put([...d.walls, ...d.tiles, ...d.lights].find(x => x.flags?.[ID]?.part === part), set); return d;
    });
    if (!game.scenes.active) for (const d of docs) d.active = d.flags[ID].key === (R.first?.(s) ?? ORDER[0]);
    const list = await F.Scene.createDocuments(docs); made.push(...list); return scenesOf(id)[0];
  } catch (e) { console.error(`${ID} | import failed`, e); for (const d of made.reverse()) await d.delete().catch(() => {}); fail(`The import failed and was taken back. (${e.message})`); } finally { making = false; }
}

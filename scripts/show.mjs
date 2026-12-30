/** What everybody sees and hears: a line of text for each event, water, dust and short machine sounds. All of it is drawn locally and can be turned off. */
import {ID, R} from "./config.mjs";
import {keyOf, stateOf, layout, advOf} from "./store.mjs";
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const S = k => game.settings.get(ID, k), calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** full, still or off. The GM can switch effects off for everybody. */
export const effects = () => !S("effectsAll") ? "off" : S("effects") === "full" && calm() ? "still" : S("effects");
export function settings() {
  const reg = (k, name, hint, o) => game.settings.register(ID, k, {name, hint, config: true, ...o, onChange: () => draw()});
  reg("effectsAll", "Effects for everybody", "Water shimmer, dust and moving carts. Off: pictures only change, nothing moves.", {scope: "world", type: Boolean, default: true});
  reg("effects", "Effects on this screen", "Still: marks and pictures without movement. A computer set to reduced motion always gets Still.", {scope: "client", type: String, choices: {full: "Moving", still: "Still", off: "Off"}, default: "full"});
  reg("sound", "Machine sounds on this screen", "Every sound also shows a line of text.", {scope: "client", type: Boolean, default: true});
  reg("volume", "Volume of machine sounds", "0 to 100", {scope: "client", type: new foundry.data.fields.NumberField({min: 0, max: 100, step: 5, initial: 50, nullable: false}), default: 50});
}
let line = null, timer = 0;
export function say(text) { line?.remove(); clearTimeout(timer); if (!text) return; line = el("div", "tl13-line", text); line.id = `${ID}-line`; line.setAttribute("role", "status"); document.body.append(line); timer = setTimeout(() => { line?.remove(); line = null; }, 6000); }
export const played = [];
export function cue(name) { if (!name) return; played.push(name); if (S("sound") && S("volume") && effects() !== undefined) foundry.audio.AudioHelper.play({src: `modules/${ID}/sounds/${name}.ogg`, volume: S("volume") / 100, autoplay: true, loop: false, channel: "environment"}, false); }
const WORDS = {pump: "The pump starts. The water sinks.", hoist: "Chains rattle. The cage comes up, and water runs into the lower path.", rumble: "A deep rumble. Dust falls.", clank: "A heavy clank.", cart: "The cart rolls.", bell: "A bell rings.", warn: "Warning: get off the marked squares.", sweep: "The rail sweep hits.", ore: "Ore crashes down.", steam: "Steam bursts out."};
let tick = null, flow = null; const loose = new Set();
const drop = o => { if (o && !o.destroyed) o.destroy({children: true}); loose.delete(o); };
export function stop() { if (tick) canvas.app?.ticker.remove(tick); tick = null; drop(flow); flow = null; [...loose].forEach(drop); }
/** Slow light on the water, under the tokens. */
async function draw() {
  stop(); const scene = canvas.ready ? canvas.scene : null, k = keyOf(scene), f = layout[k]?.flow; if (!f || effects() !== "full") return;
  const [tex, ...masks] = await Promise.all([`modules/${ID}/maps/caustic.webp`, ...f.map(x => `modules/${ID}/maps/${k}/${x.mask}.webp`)].map(s => foundry.canvas.loadTexture(s))); if (canvas.scene !== scene || flow) return;
  const z = scene.grid.size, d = scene.dimensions; flow = new PIXI.Container(); flow.eventMode = "none"; flow.elevation = 0; flow.sortLayer = canvas.primary.constructor.SORT_LAYERS.TILES; flow.sort = 1000; const parts = [];
  f.forEach((x, i) => { const [a, b, w, h] = x.rect, c = flow.addChild(new PIXI.Container()); c.position.set(d.sceneX + a * z, d.sceneY + b * z); const m = c.addChild(new PIXI.Sprite(masks[i])); m.width = w * z; m.height = h * z; for (const s of [1, -1]) { const t = c.addChild(new PIXI.TilingSprite(tex, w * z, h * z)); t.tileScale.set(s > 0 ? 1.3 : 1.7); t.alpha = .16; t.blendMode = PIXI.BLEND_MODES.ADD; t.mask = m; parts.push([t, s]); } c.wet = x.when ?? null; });
  canvas.primary.addChild(flow); canvas.primary.sortDirty = true; let last = 0;
  tick = () => { const now = performance.now(); if (now - last < 32) return; const q = Math.min(100, now - last) / 1000; last = now; const st = stateOf(scene); if (!flow || flow.destroyed) return; for (const c of flow.children) c.visible = !c.wet || (st.machine !== "pump" && !st.latch); for (const [t, s] of parts) { t.tilePosition.x += s * 9 * q; t.tilePosition.y += 5 * q; } }; canvas.app.ticker.add(tick);
}
export {draw};
/** A few falling specks, gone after a second and a half. */
function dust() {
  if (effects() !== "full") return; const c = canvas.interface.addChild(new PIXI.Container()), v = canvas.scene.dimensions.sceneRect, z = canvas.scene.grid.size, t0 = performance.now(); loose.add(c); c.eventMode = "none";
  const cells = layout[keyOf(canvas.scene)].floor; for (let i = 0; i < 46; i++) { const [x, y] = cells[Math.floor(Math.random() * cells.length)], g = c.addChild(new PIXI.Graphics()); g.beginFill(0xd9cbb2, .55).drawCircle(0, 0, z * (.02 + Math.random() * .05)).endFill(); g.position.set(v.x + (x + Math.random()) * z, v.y + (y + Math.random()) * z); g.v = z * (.3 + Math.random() * .6); }
  const step = () => { const p = (performance.now() - t0) / 1500; if (c.destroyed || p >= 1) { canvas.app?.ticker.remove(step); drop(c); return; } c.alpha = 1 - p; for (const g of c.children) g.y += g.v / 60; }; canvas.app.ticker.add(step);
}
const seen = new Map();
export const listeners = [];
/** Called when a scene was updated: finds the new step and shows it once. */
export function news(scene, changed) {
  const f = changed.flags?.[ID]; if (!f || !canvas.ready || advOf(scene) !== advOf(canvas.scene)) return;
  if (f.notice && scene === canvas.scene) say(scene.getFlag(ID, "notice").text);
  if (!f.state) return; const s = stateOf(scene), old = seen.get(advOf(scene)); if (old && old.n >= s.n) return; seen.set(advOf(scene), foundry.utils.deepClone(s)); const l = s.log.at(-1), here = l?.n === s.n && l.k === keyOf(canvas.scene);
  for (const fn of listeners) fn(old, s, here); if (here && l.c) { cue(l.c); say(WORDS[l.c]); if (l.c === "rumble") dust(); }
}
export const remember = () => { const s = stateOf(canvas.scene); if (s) seen.set(advOf(canvas.scene), foundry.utils.deepClone(s)); };

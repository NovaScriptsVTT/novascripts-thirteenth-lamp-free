/** Free edition: one button adds both scenes, one small panel runs the sump. */
import {ID, TITLE, ICON, R} from "./config.mjs";
import * as store from "./store.mjs";
import * as show from "./show.mjs";
import {Panel, el} from "./panel.mjs";
const WARN = {pump: "The pipes knock. The water in the lower path is about to sink, and the cage is about to go down.", hoist: "The chains go tight. The cage is about to rise, and the lower path is about to flood."}; WARN.crankPump = WARN.pump; WARN.crankHoist = WARN.hoist;
class Sump extends Panel {
  static DEFAULT_OPTIONS = {id: `${ID}-panel`, classes: ["tl13"], position: {width: 350, height: "auto", left: 110, top: 60}, window: {title: TITLE, icon: ICON, minimizable: true}};
  static #one; static get instance() { return this.#one ??= new Sump(); }
  async _renderHTML() {
    const root = el("div", "tl13-body"), scene = canvas.scene, k = store.keyOf(scene), s = store.stateOf(scene);
    if (!s) {
      const have = store.adventures(); root.append(el("p", "", have.length ? "Your adventure is in the Scenes tab." : "Adds the two scenes, the player quick start and the handout to this world."));
      if (have.length) this.button(this.row(root), "Open it", "open", () => this.run(() => open(store.scenesOf(have[0])[0])), {cls: "tl13-main"}); this.make(root, have); this.foot(root); return root;
    }
    const now = root.appendChild(el("section", "tl13-now")); now.append(el("strong", "", scene.name)); if (k === "sump") now.append(el("p", "", R.hint(s))); now.append(el("p", "", `Pressure ${s.pressure} of 4: ${R.PRESSURE[s.pressure]}`)); this.track(now, s);
    const p = this.row(root); this.action(p, "down"); this.action(p, "up");
    if (k === "sump") { let r = this.row(root); this.action(r, "pump", undefined, {cls: "tl13-main"}); this.action(r, "hoist", undefined, {cls: "tl13-main"}); r = this.row(root); this.action(r, "crankPump"); this.action(r, "crankHoist"); r = this.row(root); this.action(r, "nera"); this.action(r, "ivo"); this.action(this.row(root), "lights"); } else this.action(this.row(root), "weather");
    this.card(root, id => WARN[id]); this.repair(root); const f = this.row(root), other = store.scenesOf(store.advOf(scene)).find(x => x !== scene); if (other) this.button(f, `Go to ${other.name}`, "go", () => this.run(() => open(other))); this.resetBox(f, root, "Reset this scene"); this.foot(root); return root;
  }
  track(box, s) { const t = box.appendChild(el("div", "tl13-track")); t.setAttribute("aria-hidden", "true"); for (let i = 1; i < 5; i++) t.append(el("i", i <= s.pressure ? "on" : "")); }
  make(root, have) { const r = this.row(root); if (!have.length) this.button(r, "Add the adventure", "create", () => this.run(async () => open(await store.create(R.start()))), {cls: "tl13-main"}); else this.button(r, "Make a separate copy", "copy", () => this.run(async () => open(await store.create(R.start(), {copy: true})))); }
}
const open = store.open;
Hooks.once("init", show.settings);
Hooks.on("getSceneControlButtons", c => { if (game.user?.isGM && c.tokens) c.tokens.tools[ID] = {name: ID, title: TITLE, icon: ICON, order: 91, button: true, visible: true, onChange: () => { const p = Sump.instance; p.rendered ? p.close() : p.render({force: true}); }}; });
Hooks.on("renderSceneDirectory", (app, html) => { if (!game.user.isGM || html.querySelector(`.${ID}`)) return; const d = el("div", `${ID} header-actions action-buttons flexrow`), b = el("button", "", `Open ${TITLE}`); b.type = "button"; b.addEventListener("click", () => Sump.instance.render({force: true})); d.append(b); (html.querySelector(".directory-header") ?? html).append(d); });
Hooks.once("ready", () => {
  const ours = () => !!store.keyOf(canvas.scene), all = () => game.user.isGM && Sump.instance.refresh(); let t; const later = () => { clearTimeout(t); t = setTimeout(all, 80); };
  const seen = () => { show.remember(); show.draw(); if (game.user.isGM && ours() && !Sump.instance.rendered) Sump.instance.render({force: true}); all(); };
  Hooks.on("canvasReady", seen); Hooks.on("canvasTearDown", () => show.stop()); Hooks.on("updateScene", (s, c) => { show.news(s, c); later(); });
  for (const h of ["updateToken", "createToken", "deleteToken", "updateWall", "updateTile", "updateAmbientLight", "deleteTile", "deleteWall", "deleteScene", "userConnected"]) Hooks.on(h, later); if (canvas.ready) seen();
});

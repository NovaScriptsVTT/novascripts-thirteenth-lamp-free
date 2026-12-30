/** Shared panel parts: a window that never loses a click, one running change at a time, and a card that shows an action before it happens. */
import {ID, R} from "./config.mjs";
import * as store from "./store.mjs";
import {el, say} from "./show.mjs";
export {el};
export class Panel extends foundry.applications.api.ApplicationV2 {
  error = ""; working = false; asking = ""; look = null; warned = false;
  #held = false; #late = false; #root = null;
  _onRender(context, options) {
    super._onRender(context, options); if (this.#root === this.element) return;
    this.#root = this.element; this.#held = this.#late = false;
    this.element.addEventListener("pointerdown", () => { this.#held = true; const once = new AbortController(), free = () => { once.abort(); setTimeout(() => { this.#held = false; if (this.#late) { this.#late = false; this.refresh(); } }); }; for (const e of ["pointerup", "pointercancel", "blur"]) window.addEventListener(e, free, {capture: true, signal: once.signal}); }, true);
  }
  refresh() { if (this.#held) this.#late = true; else if (this.rendered && !this.working) this.render(); }
  /** Keeps the keyboard focus on the same button after a redraw. */
  _replaceHTML(result, content) { const a = document.activeElement, k = content.contains(a) ? a.dataset.k : null; content.replaceChildren(result); if (k) content.querySelector(`[data-k="${k}"]`)?.focus(); }
  set(fn) { fn(); this.error = ""; this.render(); }
  async run(fn) {
    if (this.working) return; this.working = true; this.error = ""; this.asking = ""; this.render();
    try { await fn(); this.peek(null); } catch (e) { this.error = e.message; ui.notifications.error(e.message); }
    this.working = false; this.refresh(); this.render();
  }
  button(box, text, k, fn, {off = false, cls = "", tip} = {}) { const b = box.appendChild(el("button", cls, text)); b.type = "button"; b.disabled = off || this.working; b.dataset.k = k; if (tip) b.title = tip; b.addEventListener("click", fn); return b; }
  choose(box, label, k, options, value, fn, off = false) { const l = box.appendChild(el("label", "tl13-field")), s = el("select"); l.append(el("span", "", label), s); s.dataset.k = k; for (const [v, t] of options) { const o = s.appendChild(el("option", "", t)); o.value = v; o.selected = v === value; } s.disabled = off || this.working; s.addEventListener("change", () => fn(s.value)); return s; }
  row(box, cls = "") { return box.appendChild(el("div", `tl13-row ${cls}`)); }
  /** An action button opens the card first. Nothing is written. */
  action(box, id, arg, {text, cls} = {}) {
    const scene = canvas.scene, s = store.stateOf(scene), k = store.keyOf(scene), a = R.acts[id], bad = a.can(s, k, arg);
    return this.button(box, text ?? R.label(a, s, k), id + (arg ? `-${Object.values(arg).join("-")}` : ""), () => this.set(() => this.peek({id, arg, n: s.n, scene: scene.id})), {off: !!bad, tip: bad ?? a.says(s, k, arg), cls: `${cls ?? ""} ${this.look?.id === id ? "tl13-on" : ""}`});
  }
  peek(look) { this.look = look; this.warned = false; }
  /** What the shown action would do now, and who is in the way. */
  card(root, warning) {
    const v = this.look; if (!v) return; const scene = canvas.scene; if (v.scene !== scene?.id) { this.look = null; return; }
    const s = store.stateOf(scene), k = store.keyOf(scene), a = R.acts[v.id], c = root.appendChild(el("section", "tl13-card")); c.append(el("strong", "", `Preview: ${v.text ?? R.label(a, s, k)}`));
    const stale = v.n !== s.n, bad = stale ? "The mine has moved on since this preview. Close it and look again." : a.can(s, k, v.arg), hit = bad ? [] : a.stop?.(s, store.at(scene), v.arg) ?? [];
    c.append(el("p", "", bad ?? a.says(s, k, v.arg))); for (const h of hit) c.append(el("p", "tl13-warn", h)); if (hit.length) c.append(el("p", "tl13-small", "Move them first. The change is refused until the way is clear.")); if (v.note) c.append(el("p", "tl13-small", v.note));
    const r = this.row(c), w = warning?.(v.id); if (w && !stale) this.button(r, this.warned ? "Party is warned" : "Warn the party", "warn-party", () => this.run2(async () => { await store.tell(scene, w); this.warned = true; }), {off: this.warned || !store.mayAct()});
    this.button(r, "Apply", "apply", () => this.run(() => this.apply(scene, v)), {off: !!bad || !!hit.length || !store.mayAct(), cls: "tl13-main"}); this.button(r, "Cancel", "cancel", () => this.set(() => this.cancel(v)));
  }
  async run2(fn) { try { await fn(); } catch (e) { this.error = e.message; } this.render(); }
  apply(scene, v) { return store.act(scene, v.n, v.id, v.arg); }
  cancel() { this.peek(null); }
  /** Messages at the end of every panel. */
  foot(root) {
    if (!store.mayAct()) root.append(el("p", "tl13-warn", "Another GM is the active GM. This panel can only look."));
    if (this.working) root.append(el("p", "tl13-busy", "Working…")); if (this.error) { const e = root.appendChild(el("p", "tl13-error", this.error)); e.setAttribute("role", "alert"); }
  }
  repair(root) {
    const scene = canvas.scene, s = store.stateOf(scene), off = store.altered(scene, s), hurt = store.broken.has(store.advOf(scene)); if (!off.length && !hurt || this.working) return;
    const c = root.appendChild(el("section", "tl13-warn")); c.append(el("p", "", hurt ? "A change failed halfway. The encounter is paused." : `Changed by hand: ${off.join(", ")}.`)); this.button(this.row(c), "Repair", "repair", () => this.run(() => store.repair(scene)), {off: !store.mayAct(), tip: "Puts walls, pictures and lights of this adventure back in step with its progress. Tokens stay."});
  }
  resetBox(row, root, name) {
    const scene = canvas.scene, s = store.stateOf(scene); if (this.asking !== "reset") return this.button(row, name, "reset", () => this.set(() => this.asking = "reset"), {off: !store.mayAct()});
    const c = root.appendChild(el("section", "tl13-card")); c.append(el("p", "", `Put "${scene.name}" back to its start? Pressure, the other scenes and all tokens stay.`)); const r = this.row(c); this.button(r, "Yes, reset", "reset-yes", () => this.run(() => store.reset(scene, s.n)), {cls: "tl13-main"}); this.button(r, "No", "reset-no", () => this.set(() => this.asking = ""));
  }
}

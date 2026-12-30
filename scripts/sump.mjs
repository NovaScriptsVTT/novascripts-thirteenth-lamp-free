/** Rules of the minehead and the sump. No Foundry code in here, so every action can be tested on its own.
 *  look(): what each part of a scene must be in a state.  acts: what the GM can do.  A state holds progress only, never an answer. */
export const PRESSURE = ["The mine holds", "Dust falls from the roof", "The landing groans", "The stair is half blocked", "The old wall gives way"];
export const start = () => ({v: 1, n: 0, pressure: 0, storm: false, dark: {}, machine: "none", nera: false, ivo: false, latch: false, log: []});
const wall = on => ({move: on ? 20 : 0}), tile = on => ({alpha: on ? 1 : 0}), lamp = on => ({hidden: !on});
/** Working lights or blackout: the named lamps, and Foundry's own light over the whole scene. */
export const lamps = (names, out) => Object.fromEntries(names.map(n => [`Light:${n}`, lamp(!out)]));
export const scene = (dark, all) => ({"environment.darknessLevel": dark, "environment.globalLight.enabled": all});
export const looks = {
  minehead: s => ({"Tile:storm": tile(s.storm), Scene: {...scene(s.storm ? .55 : 0, true), weather: s.storm ? "rain" : ""}}),
  sump: s => {
    const wet = s.machine !== "pump" && !s.latch, up = s.machine === "hoist" || s.latch;
    return {"Tile:water": tile(wet), "Tile:cage": tile(up), "Tile:cagebars": tile(!up), "Tile:lampPump": tile(s.machine === "pump" && !s.latch), "Tile:lampHoist": tile(s.machine === "hoist" && !s.latch), "Tile:lower": tile(!s.latch),
      "Wall:floodA": wall(wet), "Wall:floodB": wall(wet), "Wall:cage": wall(!up), "Wall:lower": {move: s.latch ? 0 : 20, sight: s.latch ? 0 : 20, light: s.latch ? 0 : 20, sound: s.latch ? 0 : 20},
      "Light:lampPump": lamp(s.machine === "pump" && !s.latch), "Light:lampHoist": lamp(s.machine === "hoist" && !s.latch), "Light:cage": lamp(up && !s.dark.sump), ...lamps(["stair", "landing", "refuge", "ledge"], s.dark.sump), Scene: scene(s.dark.sump ? .75 : .3, !s.dark.sump)};
  }
};
const no = m => { throw new Error(m); };
export const raise = (s, k = 1) => ({...s, pressure: Math.min(4, s.pressure + k)});
export const names = l => l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0];
const wet = s => s.machine !== "pump" && !s.latch, raised = s => s.machine === "hoist" || s.latch;
/** Who would be caught when the sump goes from state s to state t. at(zone) gives the names of the tokens that stand there. */
export function caught(s, t, at) {
  const o = [];
  if (wet(t) && !wet(s)) { const w = at("water"), l = at("ledge"); if (w.length) o.push(`${names(w)} would be under the rising water.`); if (l.length) o.push(`${names(l)} would be cut off on Nera's ledge.`); }
  if (raised(s) && !raised(t)) { const c = at("cage"); if (c.length) o.push(`${names(c)} would go down with the cage.`); }
  return o;
}
/** The same question for Undo, Reset and a loaded save, for one scene. */
export const danger = {sump: caught};
const RESULT = {pump: "The water runs out of the lower path. The cage stays below, its gate is shut.", hoist: "The cage comes up and its gate opens. Water covers the lower path."};
const machine = (to, crank) => ({
  scene: "sump", label: crank ? `Hand crank: ${to === "pump" ? "drain the path" : "raise the cage"}` : to === "pump" ? "Lamp to the Pump" : "Lamp to the Hoist", cue: to,
  can: s => s.latch ? "The latch is set. The machines are locked." : s.machine === to ? `The ${to === "pump" ? "pump" : "hoist"} is running already.` : null,
  stop: (s, at) => caught(s, {...s, machine: to}, at), says: s => RESULT[to] + (crank ? " It takes time: pressure goes up by one." : ""), run: s => ({...(crank ? raise(s) : s), machine: to})
});
const person = (k, name, need, where) => ({scene: "sump", label: s => s[k] ? `${name} is not safe after all` : `${name} is safe`, can: s => s.latch ? "Both are out already." : !s[k] && s.machine !== need ? `${where}` : null, says: s => s[k] ? `Takes ${name} off the list of the rescued.` : `Marks ${name} as rescued. Place or move the marker yourself.`, run: s => ({...s, [k]: !s[k]})});
export const acts = {
  pump: machine("pump"), hoist: machine("hoist"), crankPump: machine("pump", true), crankHoist: machine("hoist", true),
  nera: person("nera", "Nera", "pump", "The way to Nera is under water."), ivo: person("ivo", "Ivo", "hoist", "The cage with Ivo is below."),
  up: {label: "Pressure up", can: s => s.pressure > 3 ? "Pressure is at the top." : null, says: s => `Pressure goes to ${s.pressure + 1}: ${PRESSURE[s.pressure + 1]}.`, run: s => raise(s), cue: "rumble"},
  down: {label: "Pressure down", can: s => s.pressure ? null : "Pressure is at zero.", says: s => `Pressure goes back to ${s.pressure - 1}.`, run: s => ({...s, pressure: s.pressure - 1})},
  weather: {scene: "minehead", label: s => s.storm ? "Daylight" : "Storm night", can: () => null, says: s => s.storm ? "The minehead in daylight." : "The minehead at night, in the rain.", run: s => ({...s, storm: !s.storm})},
  lights: {label: (s, k) => s.dark[k] ? "Working lights" : "Blackout", can: (s, k) => k === "minehead" ? "The minehead has weather, not a blackout." : null, says: (s, k) => s.dark[k] ? "The lamps in this scene burn again." : "The lamps in this scene go out. Players see only their own light.", run: (s, k) => ({...s, dark: {...s.dark, [k]: !s.dark[k]}})}
};
/** The sump as it was at the start. Pressure and the other scenes stay. */
export const resets = {minehead: s => ({...s, storm: false}), sump: s => ({...s, machine: "none", nera: false, ivo: false, latch: false, dark: {...s.dark, sump: false}})};
export const label = (a, s, k) => typeof a.label === "function" ? a.label(s, k) : a.label;
/** One checked step. Throws a sentence for the GM when it may not happen. */
export function step(R, id, s, k, at = () => [], arg) {
  const a = R.acts[id] ?? no("Unknown action."); if (a.scene && a.scene !== k) no("That belongs to another scene.");
  const bad = a.can(s, k, arg); if (bad) no(bad); const hit = a.stop?.(s, at, arg) ?? []; if (hit.length) no(`${hit.join(" ")} Move them first.`);
  return {...a.run(s, k, arg), n: s.n + 1};
}
export const hint = s => s.latch ? "The way down is open." : s.nera && s.ivo ? "Both surveyors are out." : s.machine === "none" ? "Nothing runs. Water covers the lower path and the cage is below." : s.machine === "pump" ? s.nera ? "Nera is out. Ivo still waits in the cage: he needs the hoist." : "The path is dry. Nera can be brought to the landing." : s.ivo ? "Ivo is out. Nera is still on her ledge: she needs the pump." : "The cage is up. Ivo can step out.";

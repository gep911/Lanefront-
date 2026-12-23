// Lanefront "next" renderer: how a defense's weapon is laid on what it fires at (GEP 2026-12-23: "make sure the defensive
// buildings also have their weapons towards where they are firing").
// The sim lets a building fire the moment its weapon is loaded and a foe is in reach, so the view has to have the gun there by
// then. It swings to its next target while it reloads, as fast as the time left asks for; with nobody in reach it already
// follows the nearest foe on the way; and in the picture of a shot it stands exactly on the line of that shot, and stays on it
// a moment. No three.js in here: tools/gun-aim-check.js runs the same code over whole battles in Node.

const TAU = Math.PI * 2;
export const wrap = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };

// which weapon the gun on the model stands for, where it is not the first: the castle's ballista, the ravelin's cannon, the
// casemate gun, the missile turret and the Judgement lance. The rest of a fort's weapons fire from its walls and roof.
export const GUN_WI = { castle: 1, ravelin: 1, fortbunker: 1, hardfort: 1, citadel: 1 };

// one weapon's lay: a the turn from the building's own front (the rig's aux; null until first drawn), ha and hold the line of
// the last shot and how long it stays on it, idle since when it has had nothing to do, seek the foe it watches meanwhile
export const newLay = () => ({ a: null, ha: 0, hold: 0, idle: 0, seek: null, seekT: 0 });

const SEEK_T = 0.4, IDLE_T = 8, HOLD_T = 0.3, FASTEST = 14; // s, s, s, radians a second
// how briskly it turns when nothing hurries it (radians a second): a siege engine or a howitzer slowly, a machine gun quickly
const easy = w => !w ? 2 : w.minRange ? 1.3 : w.cd >= 3 ? 2.2 : 4;
const alive = st => (st && st.target && st.target.alive ? st.target : null);
const heading = (px, py, x, y, yaw) => wrap(Math.atan2(-(y - py), x - px) - yaw);

// a frame of it. b: the building, yaw: the way it stands, (px, py): the gun's pivot on the field, wi: its weapon, dt: seconds of
// the battle since the last frame, find(b, wi): the nearest foe on the way, or null
export function layGun(L, b, yaw, px, py, wi, dt, find) {
  const ws = b.ws || [], own = alive(ws[wi]);
  let t = own; for (let i = 0; !t && i < ws.length; i++) t = alive(ws[i]); // (its own weapon has no target: the fight the others are in)
  if (t) { L.idle = 0; L.seek = null; L.seekT = 0; }
  else {
    L.idle += dt; L.seekT -= dt;
    if (L.seekT <= 0) { L.seekT = SEEK_T; L.seek = find ? find(b, wi) : null; }
    if (L.seek && L.seek.alive) { t = L.seek; L.idle = 0; }
  }
  if (L.a == null) return (L.a = t ? heading(px, py, t.x, t.y, yaw) : 0); // (just come into view: no swing from its front)
  const left = own ? Math.max(0.05, ws[wi].cd - 0.1) : 9; // the time until it may fire
  let want = L.a, rate = easy(b.weapons && b.weapons[wi]);
  if (L.hold > 0) { L.hold -= dt; want = L.ha; }
  else if (t) want = heading(px, py, t.x, t.y, yaw);
  else if (L.idle > IDLE_T) { want = 0; rate *= 0.4; } // nobody near for a while: back to its front
  const off = wrap(want - L.a), d = Math.abs(off);
  if (own) rate = Math.min(FASTEST, Math.max(rate, d / left * 1.3));
  return (L.a = wrap(L.a + Math.sign(off) * Math.min(d * (1 - Math.exp(-dt * (own ? 10 + 2 / left : 8))), rate * dt)));
}

// it fires at (tx, ty), its next shot `cd` seconds away: on that line in this picture. Returns how far off it had been.
export function layShot(L, yaw, px, py, tx, ty, cd) {
  const h = heading(px, py, tx, ty, yaw), off = L.a == null ? 0 : wrap(h - L.a);
  L.a = L.ha = h; L.hold = Math.min(HOLD_T, (cd || 0) * 0.35);
  return off;
}

// the pivot and the mouth of the gun on a model (model units), from its geometry: the parts that turn (rig codes 4 turret,
// 5 barrel), and the furthest forward and up of them (every gun points at +x at rest). null: nothing on it turns.
export function gunOf(pos, rig, n) {
  let px = 0, py = 0, pz = 0, any = false; const c = [];
  for (let i = 0; i < n; i++) {
    const k = rig[i * 4 + 3], ty = k % 16; if (ty < 3.5 || ty > 5.5 || k > 15.5) continue;
    if (!any) { any = true; px = rig[i * 4]; py = rig[i * 4 + 1]; pz = rig[i * 4 + 2]; }
    c.push([pos[i * 3] + pos[i * 3 + 1] * 0.6, i]);
  }
  if (!any) return null;
  c.sort((a, b) => b[0] - a[0]);
  const m = [0, 0, 0], q = Math.min(24, c.length);
  for (let j = 0; j < q; j++) for (let k = 0; k < 3; k++) m[k] += pos[c[j][1] * 3 + k] / q;
  return { at: [px, py, pz], mouth: m };
}

// a point of a model (model units) turned by a about the pivot, then by the building's yaw and size: on the field, y up
export function placed(p, at, a, yaw, s, x, y, z) {
  const dx = p[0] - at[0], dz = p[2] - at[2], lx = at[0] + dx * Math.cos(a) + dz * Math.sin(a), lz = at[2] + dz * Math.cos(a) - dx * Math.sin(a);
  return [x + (lx * Math.cos(yaw) + lz * Math.sin(yaw)) * s, y + p[1] * s, z + (lz * Math.cos(yaw) - lx * Math.sin(yaw)) * s];
}

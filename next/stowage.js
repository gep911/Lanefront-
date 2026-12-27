// Empires Front 3D view: what a crew hangs on its machine (2026-12-27, against pictures of the great games: "the deck is one bare plate with two cubes"). A model of the packs that is bare on
// top gets hatches, an engine grille, spare links on its bow and a tow rope, and one of three loads: a beam and cans, a rolled tarpaulin and a crate, boxes, a wheel and a shovel; a bedroll at
// the back of its turret. All of it is set into the model's own mesh as that is built (machines.js geometry()): no draw more, some hundred triangles a hull. Each thing looks for a free, level
// place of its own, so a hull that is full already gets less. Which load a copy carries goes by its number: the others shrink to a point (rig.js, by the flags below). Numbers only, no three.js.
//
//   furnish({ pos, nor, idx, part, parts, wheels, far }) -> { pos, nor, col, flag, part, idx, st } or null: what is to be added: places, normals, colours (linear) and flags of its corners, the part
//   each belongs to, its triangles, and st: the corner of the model whose spot on the page they take (their paint is col alone, but the page must not be see-through there)
//   scale({ pos, nor, idx, part, parts, big, helm }) -> the same: what tells how tall a giant is: rungs up its legs, chains that hang off its hull, lanterns, a rail round its shoulders, a door with a light in it, strips of its side's cloth;
//   helm { x, y, a, b, c }: the crown of its head, an egg about (x, y, 0), a long, b high, c wide: a visor of dark glass with fire behind its slit, two lamps, ribs over the crown, a brush of its side's colour, hoses
export const PLAIN = 32, LOAD = 64, LAMP = 2, SIDE = 1; // flags: painted by its own colour, not by the page; and times 1, 2, 3: only copies with that load have it
const CELL = 0.5, C = { olive: [0.115, 0.108, 0.058], canvas: [0.235, 0.2, 0.13], grey: [0.165, 0.16, 0.14], wood: [0.2, 0.125, 0.066], bark: [0.115, 0.078, 0.05], steel: [0.085, 0.087, 0.09], dark: [0.02, 0.02, 0.021], rust: [0.12, 0.07, 0.044], can: [0.095, 0.1, 0.055], strap: [0.045, 0.033, 0.022] };

export function furnish({ pos, nor, idx, part, parts, wheels = false, far = false }) {
  const nv = pos.length / 3, out = { pos: [], nor: [], col: [], flag: [], part: [], idx: [], st: 0 }, hull = Math.max(0, parts.findIndex(p => p.code === 0)); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, top = 0;
  for (let i = 0; i < nv; i++) { const x = pos[i * 3], z = pos[i * 3 + 2]; if (part(i) === hull) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); top = Math.max(top, pos[i * 3 + 1]); } }
  const L = x1 - x0, W = z1 - z0; if (!(L > 18 && W > 9)) return null;
  // the hull from above: how high its topmost face lies at each spot, whose it is and how level
  const nx = Math.ceil(L / CELL) + 2, nz = Math.ceil(W / CELL) + 2, H = new Float32Array(nx * nz).fill(-1e9), UP = new Float32Array(nx * nz), CORNER = new Int32Array(nx * nz); let WHO = new Int16Array(nx * nz).fill(-1);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2], ax = (pos[a * 3] - x0) / CELL, az = (pos[a * 3 + 2] - z0) / CELL, bx = (pos[b * 3] - x0) / CELL, bz = (pos[b * 3 + 2] - z0) / CELL, cx = (pos[c * 3] - x0) / CELL, cz = (pos[c * 3 + 2] - z0) / CELL, det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(det) < 1e-5) continue;
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2], vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2], n1 = uy * vz - uz * vy, n2 = uz * vx - ux * vz, n3 = ux * vy - uy * vx, up = Math.abs(n2) / (Math.hypot(n1, n2, n3) || 1);
    for (let j = Math.max(0, Math.ceil(Math.min(az, bz, cz))); j <= Math.min(nz - 1, Math.floor(Math.max(az, bz, cz))); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); i <= Math.min(nx - 1, Math.floor(Math.max(ax, bx, cx))); i++) {
      const u = ((i - ax) * (cz - az) - (cx - ax) * (j - az)) / det, v = ((bx - ax) * (j - az) - (i - ax) * (bz - az)) / det; if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
      const y = pos[a * 3 + 1] * (1 - u - v) + pos[b * 3 + 1] * u + pos[c * 3 + 1] * v, k = j * nx + i; if (y > H[k]) { H[k] = y; WHO[k] = part(a); UP[k] = up; CORNER[k] = a; }
    }
  }
  const at = (x, z) => Math.max(0, Math.min(nz - 1, Math.round((z - z0) / CELL))) * nx + Math.max(0, Math.min(nx - 1, Math.round((x - x0) / CELL))), mid = (z0 + z1) / 2, half = W / 2;
  // is there a level, free place for something long (along x) by wide, whose middle is there? Its height, or null. slack: how uneven it may be
  const free = (x, z, long, wide, slack = 0.5) => {
    if (x - long / 2 < x0 || x + long / 2 > x1 || z - wide / 2 < z0 || z + wide / 2 > z1) return null; let lo = 1e9, hi = -1e9, flat = 0, n = 0;
    for (let v = z - wide / 2; v <= z + wide / 2 + 1e-6; v += CELL) for (let u = x - long / 2; u <= x + long / 2 + 1e-6; u += CELL) { const k = at(u, v); if (WHO[k] !== hull || !(H[k] > top * 0.25)) return null; lo = Math.min(lo, H[k]); hi = Math.max(hi, H[k]); n++; if (UP[k] > 0.93) flat++; }
    return hi - lo < slack && flat > n * 0.7 ? hi - (hi - lo) * 0.35 : null;
  };
  const taken = (x, z, long, wide) => { for (let v = z - wide / 2 - 0.3; v <= z + wide / 2 + 0.3; v += CELL) for (let u = x - long / 2 - 0.3; u <= x + long / 2 + 0.3; u += CELL) WHO[at(u, v)] = -2; };

  // ---- shapes, in a frame F (a middle and its three ways) on part J with flags fl
  let F = null, J = hull, fl = PLAIN;
  const frame = (x, y, z, yaw = 0, tilt = 0) => { const c = Math.cos(yaw), s = Math.sin(yaw), a = Math.cos(tilt), b = Math.sin(tilt); F = { o: [x, y, z], x: [c * a, b, -s * a], y: [-c * b, a, s * b], z: [s, 0, c] }; };
  const put = (p, n, c) => { for (let k = 0; k < 3; k++) { out.pos.push(F.o[k] + F.x[k] * p[0] + F.y[k] * p[1] + F.z[k] * p[2]); out.nor.push(F.x[k] * n[0] + F.y[k] * n[1] + F.z[k] * n[2]); out.col.push(c[k]); } out.flag.push(fl); out.part.push(J); return out.part.length - 1; };
  const quad = (a, b, c, d, n, col) => { const i = put(a, n, col); put(b, n, col); put(c, n, col); put(d, n, col); out.idx.push(i, i + 1, i + 2, i, i + 2, i + 3); };
  // a box: the middle of its foot, its size (long, high, wide), a little narrower at the top (cut); no underside
  const box = (x, y, z, l, h, w, col, cut = 0.08) => {
    const a = l / 2, b = w / 2, c = a - cut, d = b - cut, y1 = y + h, k = m => col.map(v => v * m);
    quad([x - c, y1, z + d], [x + c, y1, z + d], [x + c, y1, z - d], [x - c, y1, z - d], [0, 1, 0], k(1.12));
    quad([x - a, y, z + b], [x + a, y, z + b], [x + c, y1, z + d], [x - c, y1, z + d], [0, 0.1, 0.99], k(0.92)); quad([x + a, y, z - b], [x - a, y, z - b], [x - c, y1, z - d], [x + c, y1, z - d], [0, 0.1, -0.99], k(0.92));
    quad([x + a, y, z + b], [x + a, y, z - b], [x + c, y1, z - d], [x + c, y1, z + d], [0.99, 0.1, 0], col); quad([x - a, y, z - b], [x - a, y, z + b], [x - c, y1, z + d], [x - c, y1, z - d], [-0.99, 0.1, 0], col);
  };
  // something round from a to b, r thick there and r1 here; its normals turn with it, so it is round to the eye; caps: the colour of its closed ends
  const rod = (a, b, r, r1, sides, col, caps = null) => {
    const w = [0, 1, 2].map(k => b[k] - a[k]), l = Math.hypot(...w) || 1; for (let k = 0; k < 3; k++) w[k] /= l; const h = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = [h[1] * w[2] - h[2] * w[1], h[2] * w[0] - h[0] * w[2], h[0] * w[1] - h[1] * w[0]], ul = Math.hypot(...u); for (let k = 0; k < 3; k++) u[k] /= ul;
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]], round = i => { const t = i / sides * 2 * Math.PI; return [0, 1, 2].map(k => u[k] * Math.cos(t) + v[k] * Math.sin(t)); }, base = out.part.length;
    for (let i = 0; i <= sides; i++) { const n = round(i); put([0, 1, 2].map(k => a[k] + n[k] * r), n, col); put([0, 1, 2].map(k => b[k] + n[k] * r1), n, col); }
    for (let i = 0; i < sides; i++) { const q = base + i * 2; out.idx.push(q, q + 2, q + 3, q, q + 3, q + 1); }
    if (caps) for (const [p, s, R] of [[a, -1, r], [b, 1, r1]]) { const n = w.map(q => q * s), m = put(p, n, caps); for (let i = 0; i <= sides; i++) { const e = round(i * s); put([0, 1, 2].map(k => p[k] + e[k] * R), n, caps); } for (let i = 1; i <= sides; i++) out.idx.push(m, m + i, m + i + 1); }
  };

  // the first free place along the hull, from u0 to u1 (0 its stern .. 1 its bow), at one of the distances vs from its middle (-1 .. 1: its sides), and what is drawn there
  const S = Math.min(1.2, Math.max(0.8, L / 36));
  const place = (u0, u1, vs, long, wide, draw, slack) => { for (const v of vs) for (let i = 0; i <= 14; i++) { const x = x0 + L * (u0 + (u1 - u0) * i / 14), z = mid + v * (half - wide / 2 - 0.3), y = free(x, z, long, wide, slack); if (y == null) continue; if (!out.st) out.st = CORNER[at(x, z)]; frame(x, y, z); draw(v < 0 ? -1 : 1); taken(x, z, long, wide); return true; } return false; };
  if (!wheels && !far) {
    // two hatches over the bow: a rim, a lid with its hinge and handle, a glass block before it
    for (const v of [0.45, -0.45]) place(0.93, 0.6, [v, v * 0.8, v * 1.3], 3.5 * S, 3.3 * S, () => { rod([0, -0.15, 0], [0, 0.26, 0], 1.6 * S, 1.52 * S, 14, C.dark); rod([0, 0, 0], [0, 0.42, 0], 1.34 * S, 1.2 * S, 14, C.olive, C.olive); box(-1.22 * S, 0.1, 0, 0.45, 0.5, 1.25 * S, C.steel); box(0.35, 0.42, 0, 0.16, 0.2, 0.8, C.dark, 0); });
    // the engine's deck: slats in a frame, dark between them
    for (const v of [0.42, -0.42]) { const l = 4.6 * S, w = 4 * S; place(0.09, 0.36, [v, v * 1.4, v * 0.7], l + 0.4, w + 0.4, () => { box(0, -0.1, 0, l + 0.6, 0.26, w + 0.6, C.olive); box(0, 0.14, 0, l, 0.06, w, C.dark, 0); for (let i = 0; i < 6; i++) box(-l / 2 + l * (i + 0.5) / 6, 0.18, 0, l / 11, 0.24, w - 0.2, C.steel, 0.06); }, 0.7); }
    // a tow rope along one side, its loop over a hook in front
    place(0.5, 0.74, [0.74, -0.74, 0.6, -0.6], L * 0.34, 1, s => { const l = L * 0.17; let a = [-l, 0.22, 0.2 * s]; for (let i = 1; i <= 5; i++) { const b = [-l + l * 2 * i / 5, 0.22, Math.sin(i * 1.7) * 0.32]; rod(a, b, 0.19, 0.19, 5, C.steel); a = b; } box(l, 0, 0, 0.7, 0.5, 0.6, C.rust); box(-l, 0, 0, 0.7, 0.5, 0.6, C.rust); }, 0.8);
  }
  // spare links on the slope of its bow, side by side in a rack
  if (!wheels) { let best = null; for (let u = 0.99; u > 0.78 && !best; u -= 0.015) { const x = x0 + L * u, a = at(x - 0.9, mid), b = at(x + 0.9, mid); if (WHO[a] !== hull || WHO[b] !== hull) continue; const tilt = Math.atan2(H[b] - H[a], 1.8), n = 5; if (tilt > -0.18 || tilt < -1.05) continue; let ok = true; for (const v of [-0.4, -0.2, 0.2, 0.4]) { const p = at(x - 0.9, mid + v * half), q = at(x + 0.9, mid + v * half); if (WHO[p] !== hull || WHO[q] !== hull || Math.abs(H[p] - H[a]) > 0.5 || Math.abs(H[q] - H[b]) > 0.5) ok = false; } if (ok) best = [x, (H[a] + H[b]) / 2, tilt, n]; }
    if (best) { const [x, y, tilt, n] = best, w = Math.min(1.9, half * 1.1 / n); frame(x, y, mid, 0, tilt); for (let i = 0; i < n; i++) { const z = (i - (n - 1) / 2) * w; box(0, -0.05, z, 1.7, 0.36, w * 0.86, C.rust, 0.05); box(0, 0.3, z, 0.42, 0.28, w * 0.8, C.steel, 0.05); } box(1, 0, 0, 0.22, 0.42, n * w, C.olive, 0); } }
  // the three loads: they share their room, for no copy has two of them
  const room = WHO.slice(), l = L * 0.4, load = (i, draw) => { WHO = room.slice(); fl = PLAIN + LOAD * i; draw(); };
  load(1, () => { // a beam to get out of the mud with, strapped along its side, and cans
    place(0.36, 0.64, [1, -1, 0.9, -0.9, 0.8, -0.8], l, 1.8, () => { rod([-l / 2, 0.85, 0], [l / 2, 0.85, 0.12], 0.88, 0.74, 9, C.bark, C.wood); for (const x of [-0.3, 0.26]) rod([x * l, 0.85, 0.03], [x * l + 0.5, 0.85, 0.05], 0.96, 0.96, 9, C.strap); }, 1);
    for (const v of [0.75, -0.75]) place(0.05, 0.4, [v, v * 0.6, v * 0.2], 1.6, 3.4, () => { for (const z of [-0.88, 0.88]) { box(0, 0, z, 0.95, 1.75, 1.55, z < 0 ? C.can : C.olive, 0.14); box(0, 1.7, z, 0.3, 0.32, 0.8, C.steel, 0.05); } box(0, 0.8, 0, 1.1, 0.2, 3.5, C.strap, 0); }, 0.7);
  });
  load(2, () => { // a tarpaulin rolled up across its stern, a crate
    const w = W * 0.52; place(0.04, 0.4, [0], 2.1, w, () => { rod([0, 0.95, -w / 2], [0, 0.9, w / 2], 0.98, 0.9, 10, C.canvas, C.grey); for (const z of [-0.32, 0, 0.32]) rod([0, 0.94, z * w - 0.18], [0, 0.94, z * w + 0.18], 1.06, 1.06, 10, C.strap); }, 0.9);
    place(0.08, 0.6, [0.7, -0.7, 0.45, -0.45, 0.9, -0.9], 2.7, 2.1, () => { box(0, 0, 0, 2.5, 1.35, 1.9, C.wood, 0.03); for (const x of [-0.85, 0.85]) box(x, 0, 0, 0.3, 1.43, 1.98, C.bark, 0.02); box(0, 1.33, 0, 2.5, 0.1, 0.3, C.bark, 0); }, 0.7);
  });
  load(3, () => { // boxes, a spare wheel and a shovel
    place(0.05, 0.4, [0.5, -0.5, 0.2, -0.2, 0.75, -0.75], 3, 2.4, () => { box(0, 0, 0, 2.8, 1.1, 2.1, C.olive, 0.06); box(0, 1.08, 0.1, 2.9, 0.18, 2.2, C.can, 0.05); box(-0.5, 1.26, 0, 1.5, 0.8, 1.7, C.grey, 0.18); box(1.42, 0.5, 0, 0.12, 0.35, 0.5, C.steel, 0); }, 0.7);
    place(0.05, 0.45, [-0.6, 0.6, -0.3, 0.3], 3, 3, () => { rod([0, 0, 0], [0, 0.72, 0], 1.45, 1.45, 14, C.dark, C.dark); rod([0, 0.3, 0], [0, 0.8, 0], 0.82, 0.76, 12, C.steel, C.steel); rod([0, 0.7, 0], [0, 0.95, 0], 0.3, 0.26, 7, C.rust, C.rust); }, 0.7);
    place(0.4, 0.7, [0.95, -0.95, 0.85, -0.85, 0.7, -0.7], 6, 1.1, () => { rod([-2.9, 0.3, 0], [1.4, 0.3, 0], 0.17, 0.17, 6, C.wood); box(2.1, 0.12, 0, 1.5, 0.2, 1, C.steel, 0.1); rod([-2.9, 0.3, -0.4], [-2.9, 0.3, 0.4], 0.16, 0.16, 5, C.wood); }, 0.9);
  });
  // on the back of its turret: a bedroll and a box, or a tarpaulin alone
  const T = parts.findIndex(p => p.code === 4); if (T >= 0) {
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; const ys = []; for (let i = 0; i < nv; i++) if (part(i) === T) { const x = pos[i * 3], z = pos[i * 3 + 2]; if (x < a0) a0 = x; if (x > a1) a1 = x; if (z < b0) b0 = z; if (z > b1) b1 = z; } const w = b1 - b0, px = parts[T].piv[0];
    if (a1 - a0 > 6 && w > 5 && px - a0 > 2.5) { // (its back wall: how high it reaches in the last fifth of its length)
      for (let i = 0; i < nv; i++) if (part(i) === T && pos[i * 3] < a0 + (a1 - a0) * 0.16 && Math.abs(pos[i * 3 + 2] - (b0 + b1) / 2) < w * 0.3) ys.push(pos[i * 3 + 1]); ys.sort((p, q) => p - q);
      if (ys.length > 4) { const lo = ys[Math.floor(ys.length * 0.1)], hi = ys[Math.floor(ys.length * 0.9)], y = lo + (hi - lo) * 0.42, m = (b0 + b1) / 2, r = Math.min(1.05, Math.max(0.6, (hi - lo) * 0.3)), q = Math.min(w * 0.33, 4.4); J = T;
        fl = PLAIN + LOAD; frame(a0 - r * 0.6, y, m); rod([0, 0, -q], [0, 0, q], r, r * 0.94, 9, C.canvas, C.grey); for (const z of [-0.55, 0.5]) rod([0, 0, z * q - 0.16], [0, 0, z * q + 0.16], r * 1.09, r * 1.09, 9, C.strap);
        fl = PLAIN + LOAD * 2; frame(a0 - r * 0.75, y - r, m); box(0, 0, -q * 0.45, r * 1.8, r * 1.7, q * 0.95, C.olive, 0.07); box(0, r * 1.68, -q * 0.45, r * 1.9, 0.16, q, C.can, 0.03); rod([0, r, q * 0.12], [0, r, q], r * 0.86, r * 0.86, 9, C.grey, C.canvas);
        fl = PLAIN + LOAD * 3; frame(a0 - r * 0.6, y - r * 0.8, m); for (const z of [-0.62, 0, 0.62]) { box(0, 0, z * q, r * 1.3, r * 1.9, q * 0.52, z ? C.can : C.grey, 0.1); box(0, r * 1.88, z * q, 0.3, 0.26, q * 0.2, C.steel, 0.04); }
      }
    }
  }
  // its number, stencilled in chalk on both sides of the turret (of the hull, where it has none): each load of the three its own two figures
  { const J0 = T >= 0 ? T : hull; let a0 = 1e9, a1 = -1e9, w0 = 1e9, w1 = -1e9, b0 = 1e9, b1 = -1e9; for (let i = 0; i < nv; i++) if (part(i) === J0) { const x = pos[i * 3], z = pos[i * 3 + 2]; if (x < a0) a0 = x; if (x > a1) a1 = x; if (z < w0) w0 = z; if (z > w1) w1 = z; }
    const zm = (w0 + w1) / 2, zh = (w1 - w0) / 2; for (let i = 0; i < nv; i++) if (part(i) === J0 && Math.abs(pos[i * 3 + 2] - zm) > zh * 0.62) { const y = pos[i * 3 + 1]; if (y < b0) b0 = y; if (y > b1) b1 = y; } // (how high its sides are: no antenna, no man in its hatch)
    if (!far && a1 - a0 > 6 && a1 - a0 < 60 && b1 - b0 > 1.6) {
      const faces = [1, -1].map(s => { const l = []; for (let t = 0; t < idx.length / 3; t++) { const A = idx[t * 3] * 3, B = idx[t * 3 + 1] * 3, D = idx[t * 3 + 2] * 3; if (part(A / 3) !== J0 || (pos[A + 2] - zm) * s < zh * 0.3) continue; const ub = pos[B] - pos[A], vb = pos[B + 1] - pos[A + 1], uc = pos[D] - pos[A], vc = pos[D + 1] - pos[A + 1], det = ub * vc - uc * vb; if (Math.abs(det) > 1e-3) l.push([pos[A], pos[A + 1], pos[A + 2], ub, vb, uc, vc, 1 / det, pos[B + 2], pos[D + 2]]); } return l; });
      const skin = (x, y, s) => { let w = null; for (const [xa, ya, za, ub, vb, uc, vc, k, zb, zc] of faces[s > 0 ? 0 : 1]) { const p = ((x - xa) * vc - uc * (y - ya)) * k, q = (ub * (y - ya) - (x - xa) * vb) * k; if (p < 0 || q < 0 || p + q > 1) continue; const z = za * (1 - p - q) + zb * p + zc * q; if (w == null || z * s > w * s) w = z; } return w; };
      // (the seven strokes of a figure, each a quad: from, to, in a box 1 wide and 2 high)
      const S7 = [[0, 1.86, 1, 2], [0.8, 1.1, 1, 1.78], [0.8, 0.22, 1, 0.9], [0, 0, 1, 0.14], [0, 0.22, 0.2, 0.9], [0, 1.1, 0.2, 1.78], [0.1, 0.93, 0.9, 1.07]], FIG = [[0, 1, 2, 3, 4, 5], [1, 2], [0, 1, 6, 4, 3], [0, 1, 6, 2, 3], [5, 6, 1, 2], [0, 5, 6, 2, 3], [0, 5, 4, 3, 2, 6], [0, 1, 2], [0, 1, 2, 3, 4, 5, 6], [6, 5, 0, 1, 2, 3]], CHALK = [0.33, 0.325, 0.3], h = Math.min(1.45, (b1 - b0) * 0.3); J = J0; F = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
      for (const s of [1, -1]) { let best = null; for (let i = 0; i < 9; i++) for (let j = 0; j < 6; j++) { // (where its side is most level)
          const x = a0 + (a1 - a0) * (0.2 + 0.07 * i), y = b0 + (b1 - b0 - 2 * h) * (0.1 + 0.16 * j); let lo = 1e9, hi = -1e9; for (const u of [-1.2, 0, 1.25]) for (const v of [0, 1, 2]) { if (lo === null) continue; const z = skin(x + u * h * 0.95, y + v * h, s); if (z == null) { lo = null; continue; } lo = Math.min(lo, z); hi = Math.max(hi, z); } if (lo !== null && (!best || hi - lo < best[2])) best = [x, y, hi - lo]; }
        if (!best || best[2] > 2.7) continue;
        for (const [load, no] of [[1, [2, 7]], [2, [4, 1]], [3, [3, 6]]]) for (const [i, n] of no.entries()) for (const k of FIG[n]) for (let e = 0; e < 3; e++) { const [ua, va, ub, vb] = S7[k], flat = ub - ua > vb - va, u0 = flat ? ua + (ub - ua) * e / 3 : ua, u1 = flat ? ua + (ub - ua) * (e + 1) / 3 : ub, v0 = flat ? va : va + (vb - va) * e / 3, v1 = flat ? vb : va + (vb - va) * (e + 1) / 3, c = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => { const X = best[0] + s * (u + i * 1.45 - 1.22) * h * 0.92, Y = best[1] + v * h, z = skin(X, Y, s); return z == null ? null : [X, Y, z + s * 0.09]; }); // (each in three, so that it follows a round turret)
          if (c.some(q => !q)) continue; fl = PLAIN + LOAD * load; quad(...c, [0, 0.12, s], CHALK); }
      }
    }
  }
  return out.idx.length ? out : null;
}

// The small things on a walker (2026-12-27: "a giant is as tall as a house: small true things tell it"). Rays through the bare model say where its skin is; what is hung on a leg goes with that leg
export function scale({ pos, nor, idx, part, parts, big = false, helm = null }) {
  const out = { pos: [], nor: [], col: [], flag: [], part: [], idx: [], st: 0 }, nt = idx.length / 3; let H = 0; for (let i = 1; i < pos.length; i += 3) if (pos[i] > H) H = pos[i];
  const K = big ? 1 : 0.8, V = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], unit = v => { const l = Math.hypot(...v) || 1; return v.map(q => q / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // the first skin along the ray from o the way d (one of the axes: ax, s: which way), what it belongs to and how it faces. The triangles are sorted into strips once an axis
  const strips = {}, CELL = 3, sorted = (u, v) => strips[u + '' + v] || (strips[u + '' + v] = (() => { const m = new Map(); for (let t = 0; t < nt; t++) { let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (let k = 0; k < 3; k++) { const i = idx[t * 3 + k] * 3, a = pos[i + u], b = pos[i + v]; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; } for (let i = Math.floor(a0 / CELL); i <= Math.floor(a1 / CELL); i++) for (let j = Math.floor(b0 / CELL); j <= Math.floor(b1 / CELL); j++) { const c = i * 1000 + j; let l = m.get(c); if (!l) m.set(c, l = []); l.push(t); } } return m; })());
  const hit = (ax, s, a, b) => { // (a, b: where on the other two axes, in their order)
    const u = ax === 0 ? 1 : 0, v = ax === 2 ? 1 : 2, l = sorted(u, v).get(Math.floor(a / CELL) * 1000 + Math.floor(b / CELL)); if (!l) return null; let best = null;
    for (const t of l) { const A = idx[t * 3] * 3, B = idx[t * 3 + 1] * 3, C = idx[t * 3 + 2] * 3, ua = pos[A + u], va = pos[A + v], ub = pos[B + u] - ua, vb = pos[B + v] - va, uc = pos[C + u] - ua, vc = pos[C + v] - va, det = ub * vc - uc * vb; if (Math.abs(det) < 1e-6) continue;
      const p = ((a - ua) * vc - uc * (b - va)) / det, q = (ub * (b - va) - (a - ua) * vb) / det; if (p < 0 || q < 0 || p + q > 1) continue; const w = pos[A + ax] * (1 - p - q) + pos[B + ax] * p + pos[C + ax] * q; if (!best || w * s < best.w * s) best = { w, i: A / 3 }; }
    if (!best) return null; const at = [0, 0, 0]; at[ax] = best.w; at[u] = a; at[v] = b; return { at, part: part(best.i), i: best.i, n: [nor[best.i * 3], nor[best.i * 3 + 1], nor[best.i * 3 + 2]] };
  };
  let J = 0, fl = PLAIN;
  const put = (p, n, c) => { out.pos.push(...p); out.nor.push(...n); out.col.push(...c); out.flag.push(fl); out.part.push(J); return out.part.length - 1; };
  const box = (o, x, y, z, a, b, c, col) => { // (half sizes a, b, c along x, y, z about o)
    for (const [n, u, v, k, i, j] of [[x, y, z, a, b, c], [y, z, x, b, c, a], [z, x, y, c, a, b]]) for (const s of [1, -1]) { const m = V(o, n, k * s), N = n.map(q => q * s), e = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([p, q]) => put(V(V(m, u, i * p), v, j * q * s), N, col)); out.idx.push(e[0], e[1], e[2], e[0], e[2], e[3]); }
  };
  const rod = (a, b, r, col, n = 5) => { const w = unit(V(b, a, -1)), u = unit(cross(Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], w)), v = cross(w, u), base = out.part.length; for (let i = 0; i <= n; i++) { const t = i / n * 2 * Math.PI, d = V(u.map(q => q * Math.cos(t)), v, Math.sin(t)); put(V(a, d, r), d, col); put(V(b, d, r), d, col); } for (let i = 0; i < n; i++) { const q = base + i * 2; out.idx.push(q, q + 2, q + 3, q, q + 3, q + 1); } };
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], IRON = [0.05, 0.047, 0.045], WORN = [0.125, 0.12, 0.114], BRASS = [0.2, 0.118, 0.044], DARK = [0.018, 0.016, 0.015], FLAME = [1, 0.62, 0.24], CLOTH = [0.5, 0.5, 0.5];
  const own = q => { J = q.part; if (!out.st) out.st = q.i; };
  // rungs up the outer side of each leg, from its ankle to its hip
  const legs = parts.map((p, j) => (p.code % 16 === 15 && Math.floor(p.code / 64) !== 3 ? j : -1)).filter(j => j >= 0);
  for (const j of legs) { const p = parts[j], s = p.piv[2] < 0 ? -1 : 1, kx = p.knee ? p.knee[0] : p.piv[0]; for (let y = p.piv[1] * 0.3; y < p.piv[1] * 1.02; y += 0.95 * K) { const q = hit(2, -s, kx, y); if (!q || q.part !== j) continue; own(q); const o = V(q.at, Z, s * 0.42 * K); fl = PLAIN; box(o, X, Y, Z, 0.6 * K, 0.08 * K, 0.08 * K, WORN); for (const e of [-0.53, 0.53]) box(V(V(o, X, e * K), Z, -s * 0.35 * K), X, Y, Z, 0.07 * K, 0.07 * K, 0.4 * K, IRON); } }
  // chains off its front and its flanks, a hook at the end: links by turns flat and on edge
  const chain = (o, n, far) => { fl = PLAIN; let y = o[1]; for (let i = 0; i < n; i++, y -= 0.78 * K) { const t = i / n, m = [o[0] + far[0] * Math.sin(t * 2.2), y, o[2] + far[2] * Math.sin(t * 2.2)]; if (i % 2) box(m, X, Y, Z, 0.12 * K, 0.5 * K, 0.3 * K, WORN); else box(m, X, Y, Z, 0.3 * K, 0.5 * K, 0.12 * K, IRON); } box([o[0] + far[0], y - 0.5 * K, o[2] + far[2]], X, Y, Z, 0.34 * K, 0.7 * K, 0.34 * K, WORN); };
  const mid = parts[legs[0]] ? parts[legs[0]].piv[1] : H * 0.4, wide = Math.max(...legs.map(j => Math.abs(parts[j].piv[2])), H * 0.08);
  for (const [y, z, n] of [[H * 0.56, wide * 0.92, 9], [H * 0.5, -wide * 1.05, 12], [H * 0.6, -wide * 0.55, 6]]) { const q = hit(0, -1, y, z); if (q && q.at[0] > 0) { own(q); chain(V(q.at, X, 0.4 * K), n, [0.3, 0, 0]); } }
  // lanterns on brackets at its flanks and its front
  const lamp = (q, n) => { own(q); const o = V(q.at, n, 1.15 * K); fl = PLAIN; box(V(q.at, n, 0.55 * K), X, Y, Z, 0.12 * K + Math.abs(n[0]) * 0.6 * K, 0.12 * K, 0.12 * K + Math.abs(n[2]) * 0.6 * K, IRON); box(V(o, Y, -0.35 * K), X, Y, Z, 0.55 * K, 0.14 * K, 0.55 * K, BRASS); box(V(o, Y, -1.75 * K), X, Y, Z, 0.55 * K, 0.12 * K, 0.55 * K, BRASS); for (const a of [-1, 1]) for (const b of [-1, 1]) box(V(V(V(o, Y, -1.05 * K), X, a * 0.45 * K), Z, b * 0.45 * K), X, Y, Z, 0.08 * K, 0.66 * K, 0.08 * K, IRON); fl = PLAIN + LAMP; box(V(o, Y, -1.05 * K), X, Y, Z, 0.36 * K, 0.6 * K, 0.36 * K, FLAME); };
  for (const [y, z] of [[mid * 1.12, wide * 0.62], [mid * 1.12, -wide * 0.62]]) { const q = hit(0, -1, y, z); if (q) lamp(q, X); }
  // a door in its back with a light behind its grate, a step under it
  { const q = hit(0, 1, H * 0.5, 0) || hit(0, 1, H * 0.42, 0); if (q) { own(q); const o = V(q.at, X, -0.2 * K); fl = PLAIN; box(o, X, Y, Z, 0.35 * K, 2.1 * K, 1.35 * K, IRON); box(V(o, Y, 2.2 * K), X, Y, Z, 0.5 * K, 0.2 * K, 1.6 * K, BRASS); box(V(V(o, Y, -2.3 * K), X, -0.7 * K), X, Y, Z, 0.9 * K, 0.14 * K, 1.6 * K, WORN); fl = PLAIN + LAMP; box(V(V(o, X, -0.3 * K), Y, 0.5 * K), X, Y, Z, 0.12 * K, 0.85 * K, 0.75 * K, FLAME); } }
  // its head (2026-12-27: "the giant's head is a blank brown ball"): what looks up at the player is a helmet with a visor, not an egg
  if (helm) {
    const { x: hx, y: hy, a, b, c } = helm, q0 = hit(0, -1, hy + b * 0.35, c * 0.3), G = c / 3.55, at = (t, e, k = 0) => [hx + (a + k) * Math.cos(e) * Math.cos(t), hy + (b + k) * Math.sin(e), (c + k) * Math.cos(e) * Math.sin(t)];
    const tri = (i, j, k) => { const P = out.pos, p = n => [P[n * 3], P[n * 3 + 1], P[n * 3 + 2]], A = p(i), w = cross(V(p(j), A, -1), V(p(k), A, -1)), N = out.nor; if (w[0] * N[i * 3] + w[1] * N[i * 3 + 1] + w[2] * N[i * 3 + 2] < 0) out.idx.push(i, k, j); else out.idx.push(i, j, k); };
    const band = (rows, cols) => { for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i + 1 < rows[r].length; i++) { const [A, B, D, E] = [rows[r][i], rows[r][i + 1], rows[r + 1][i + 1], rows[r + 1][i]], n = unit(cross(V(B, A, -1), V(E, A, -1))), m = [(A[0] + D[0]) / 2 - hx, (A[1] + D[1]) / 2 - hy + b * 0.2, (A[2] + D[2]) / 2], f = n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? -1 : 1, N = n.map(v => v * f); fl = cols[r][3] || PLAIN; const v = [A, B, D, E].map(z => put(z, N, cols[r].slice(0, 3))); tri(v[0], v[1], v[2]); tri(v[0], v[2], v[3]); } };
    if (q0) { own(q0); const DIM = [0.013, 0.015, 0.02], HOT = [1, 0.62, 0.24, PLAIN + LAMP], arc = (e, k, w, n = 10) => Array.from({ length: n + 1 }, (_, i) => at((i / n * 2 - 1) * w, e, k * G));
      // the visor: a hood of steel over the brow, two panes of dark glass, between them the slit that glows, a sill
      band([arc(0.72, 0.02, 1.25), arc(0.62, 0.62, 1.25), arc(0.52, 0.66, 1.25), arc(0.44, 0.34, 1.2), arc(0.28, 0.46, 1.2), arc(0.16, 0.5, 1.2), arc(0.02, 0.4, 1.2), arc(-0.02, 0.84, 1.25), arc(-0.14, 0.8, 1.25), arc(-0.2, 0.05, 1.25)], [WORN, WORN, IRON, DIM, HOT, DIM, IRON, WORN, IRON]);
      for (const t of [-0.95, -0.42, 0.42, 0.95]) { const p = at(t, 0.52, 0.55 * G), r = at(t, 0.0, 0.62 * G); rod(p, r, 0.13 * G, WORN, 4); } // (bars before the glass)
      // two ribs over the crown from ear to ear, and one along each side
      for (const x of [-0.42, 0.3]) for (let i = 0; i < 12; i++) { const f = u => { const t = u / 12 * Math.PI, y = Math.sin(t), z = Math.cos(t), r = Math.sqrt(1 - x * x); return [hx + (a + 0.2 * G) * x, hy + (b + 0.22 * G) * y * r, (c + 0.22 * G) * z * r]; }; fl = PLAIN; rod(f(i), f(i + 1), 0.27 * G, i % 3 ? IRON : WORN, 5); }
      // discs at its ears with a bolt in each, a lamp over each eye that looks where it looks
      for (const s of [1, -1]) { const e = [hx - a * 0.05, hy - b * 0.05, s * (c - 0.1)]; fl = PLAIN; rod(e, V(e, Z, s * 0.8 * G), 1.25 * G, WORN, 12); rod(V(e, Z, s * 0.7 * G), V(e, Z, s * 0.82 * G), 0.01, IRON, 3); const cap = put(V(e, Z, s * 0.8 * G), [0, 0, s], IRON); for (let i = 0; i <= 12; i++) { const t = i / 12 * 2 * Math.PI; put(V(V(V(e, Z, s * 0.8 * G), X, Math.cos(t) * 1.25 * G), Y, Math.sin(t) * 1.25 * G), [0, 0, s], IRON); } for (let i = 1; i <= 12; i++) tri(cap, cap + i, cap + i + 1); rod(V(e, Z, s * 0.75 * G), V(e, Z, s * 1.15 * G), 0.42 * G, WORN, 6);
        const o = at(s * 1.02, 0.7, 0.62 * G), d = unit([0.86, 0.46, s * 0.2]), u = unit(cross(Y, d)), v = cross(d, u); fl = PLAIN; rod(V(o, d, -0.9 * G), V(o, d, 0.6 * G), 0.5 * G, IRON, 9); const m = (fl = PLAIN + LAMP, put(V(o, d, 0.5 * G), d, FLAME)); for (let i = 0; i <= 9; i++) { const t = i / 9 * 2 * Math.PI; put(V(V(V(o, d, 0.5 * G), u, Math.cos(t) * 0.4 * G), v, Math.sin(t) * 0.4 * G), d, FLAME); } for (let i = 1; i <= 9; i++) tri(m, m + i, m + i + 1); }
      // a brush of its side's colour along the crown, stiff and cut in steps, in a shoe of steel: only on every third (the flags' LOAD: each copy has one of three heads and one of three loads, "the rear mech clones the front one")
      { const n = 17, foot = [], top = []; for (let i = 0; i <= n; i++) { const e = 0.95 + (Math.PI - 0.95 - 0.35) * i / n, p = [hx + (a + 0.35 * G) * Math.cos(e), hy + (b + 0.6 * G) * Math.sin(e), 0], h = (1.1 + 1.25 * Math.sin(Math.PI * Math.min(1, i / n * 0.8 + 0.15))) * G; foot.push(p); top.push([p[0] + Math.cos(e) * h * 0.8, p[1] + Math.sin(e) * h + 0.2 * G, 0]); }
        for (let i = 0; i < n; i++) { fl = PLAIN + LOAD; rod(V(foot[i], Y, -0.1 * G), V(foot[i + 1], Y, -0.1 * G), 0.42 * G, WORN, 5); fl = PLAIN + LOAD + SIDE; const w = 0.36 * G, k = [1, 0.9, 0.96][i % 3], T0 = V(foot[i], V(top[i], foot[i], -1), k), T1 = V(foot[i + 1], V(top[i + 1], foot[i + 1], -1), k); for (const s of [1, -1]) { const v = [V(foot[i], Z, s * w), V(foot[i + 1], Z, s * w), V(T1, Z, s * w * 0.8), V(T0, Z, s * w * 0.8)].map((p, j) => put(p, [0, 0.15, s], CLOTH.map(q => q * (j > 1 ? [1, 0.72, 0.88][i % 3] : 0.3)))); tri(v[0], v[1], v[2]); tri(v[0], v[2], v[3]); } const up = unit(V(V(top[i], foot[i], -1), V(top[i + 1], foot[i + 1], -1))), v = [V(T0, Z, w * 0.8), V(T1, Z, w * 0.8), V(T1, Z, -w * 0.8), V(T0, Z, -w * 0.8)].map(p => put(p, up, CLOTH)); tri(v[0], v[1], v[2]); tri(v[0], v[2], v[3]); } }
      // the second wears a comb of steel blades, the third a ring of lamps on a mast behind its head
      for (let i = 0; i < 5; i++) { const e = 1.0 + i * 0.36, p = at(0, e), d = unit([Math.cos(e) * 0.8 - 0.35, Math.sin(e) + 0.2, 0]), l = (1.9 + 1.7 * Math.sin((i + 0.6) / 5 * Math.PI)) * G; fl = PLAIN + LOAD * 2; const w = unit(cross(d, Z)), f = [V(V(p, w, -0.75 * G), d, -0.3 * G), V(V(p, w, 0.75 * G), d, -0.3 * G), V(V(p, w, -0.1 * G), d, l)]; for (const s of [1, -1]) { const v = f.map((r, j) => put(V(r, Z, s * (j < 2 ? 0.3 : 0.04) * G), [0, 0.1, s], i % 2 ? WORN : [0.13, 0.125, 0.12])); tri(v[0], v[1], v[2]); } }
      { const m = [hx - a * 1.25, hy + b * 0.2, 0], t = V(m, Y, 6.2 * G); fl = PLAIN + LOAD * 3; rod(V(m, Y, -3 * G), t, 0.3 * G, IRON, 6); rod(V(t, Z, -2.4 * G), V(t, Z, 2.4 * G), 0.24 * G, IRON, 5); for (const z of [-2.1, 0, 2.1]) { const o = V(V(t, Z, z * G), Y, 0.75 * G), d = unit([0.93, -0.36, 0]), u = Z, v = cross(d, u); fl = PLAIN + LOAD * 3; rod(V(o, d, -0.7 * G), V(o, d, 0.55 * G), 0.95 * G, z ? WORN : IRON, 10); fl = PLAIN + LOAD * 3 + LAMP; const c0 = put(V(o, d, 0.45 * G), d, FLAME); for (let i = 0; i <= 10; i++) { const r = i / 10 * 2 * Math.PI; put(V(V(V(o, d, 0.45 * G), u, Math.cos(r) * 0.82 * G), v, Math.sin(r) * 0.82 * G), d, FLAME); } for (let i = 1; i <= 10; i++) tri(c0, c0 + i, c0 + i + 1); } }
      // what the three carry: shells for its gun in a crate behind the left shoulder; a box of rockets behind the right one; a tarpaulin and a chest
      const PAINTED = [0.115, 0.108, 0.058], wideAt = big ? 17.5 : 9.5, U = big ? 1 : 0.62;
      for (const s of [1, -1]) { let q = null; for (const x of [-4.6, -4, -3.4, -5.2]) if (!q) { const h = hit(1, -1, x * U, s * wideAt); if (h && h.part === 0) q = h; } if (!q) continue; own(q); const o = q.at; // (behind the shoulder's crown)
       
        if (s > 0) { fl = PLAIN + LOAD * 2; const c = V(o, Y, 1.4 * U); rod(V(o, Y, -3 * U), c, 1.2 * U, IRON, 8); box(V(c, Y, 2.1 * U), unit([0.95, 0.3, 0]), unit([-0.3, 0.95, 0]), Z, 3.4 * U, 2 * U, 3.3 * U, PAINTED); const d = unit([0.95, 0.3, 0]), v = unit([-0.3, 0.95, 0]); for (const b0 of [-1, 1]) for (const z of [-2.1, 0, 2.1]) { const p = V(V(V(V(c, Y, 2.1 * U), d, 3.3 * U), v, b0 * 0.95 * U), Z, z * U); rod(V(p, d, -0.4 * U), V(p, d, 0.45 * U), 0.86 * U, IRON, 8); rod(V(p, d, 0.05 * U), V(p, d, 0.95 * U), 0.5 * U, [0.3, 0.06, 0.03], 6); } }
        else { fl = PLAIN + LOAD * 3; const c = V(o, Y, 1.1 * U); rod(V(c, Z, -2.8 * U), V(c, Z, 2.8 * U), 1.15 * U, [0.2, 0.165, 0.1], 9); for (const z of [-1.5, 1.5]) rod(V(c, Z, (z - 0.2) * U), V(c, Z, (z + 0.2) * U), 1.26 * U, DARK, 9); box(V(V(o, X, -2.6 * U), Y, 0.5 * U), X, Y, Z, 1.3 * U, 1.2 * U, 1.7 * U, PAINTED);
          fl = PLAIN + LOAD; box(V(o, Y, 0.5 * U), X, Y, Z, 1.5 * U, 0.9 * U, 3 * U, PAINTED); for (const x of [-0.72, 0.72]) for (const z of [-2.1, -0.7, 0.7, 2.1]) { const p = V(V(V(o, X, x * U), Z, z * U), Y, 1.2 * U); rod(p, V(p, Y, 2.1 * U), 0.6 * U, BRASS, 7); rod(V(p, Y, 1.9 * U), V(p, Y, 3.1 * U), 0.42 * U, WORN, 6); } } }
      // hoses from its jaw down to its breast
      for (const s of [1, -1]) { let p = [hx + a * 0.72, hy - b * 0.72, s * c * 0.66]; for (let i = 1; i <= 5; i++) { const t = i / 5, r = [hx + a * (0.72 + 0.42 * Math.sin(t * 2.4)), hy - b * (0.72 + 1.15 * t), s * c * (0.66 + 0.75 * t)]; fl = PLAIN; rod(p, r, 0.36 * G, i % 2 ? DARK : IRON, 6); p = r; } }
    }
  }
  // a rail round the crown of each shoulder: men stand there when it is mended
  if (big) for (const s of [1, -1]) { let c = null; for (let x = -4; x <= 4; x += 2) for (let z = 13; z <= 21; z += 2) { const q = hit(1, -1, x, z * s); if (q && (!c || q.at[1] > c.at[1])) c = q; } if (!c) continue;
    const post = []; for (let i = 0; i < 12; i++) { const t = i / 12 * 2 * Math.PI, q = hit(1, -1, c.at[0] + Math.cos(t) * 4.9, c.at[2] + Math.sin(t) * 4.9); post.push(q && c.at[1] - q.at[1] < 7 && c.at[1] - q.at[1] > -0.5 ? q : null); }
    post.forEach((q, i) => { if (!q) return; own(q); fl = PLAIN; const top = V(q.at, Y, 2.1); box(V(q.at, Y, 1), X, Y, Z, 0.1, 1.15, 0.1, IRON); const n = post[(i + 1) % 12]; if (n) { rod(top, V(n.at, Y, 2.1), 0.1, BRASS, 4); rod(V(q.at, Y, 1.15), V(n.at, Y, 1.15), 0.07, IRON, 4); } });
    // strips of its side's cloth from the shoulder's rim, torn at the end
    for (const x of [-5.5, 0, 5.5]) { const q = hit(2, -s, x, c.at[1] - 8.5); if (!q || Math.abs(q.at[2]) < 12) continue; own(q); fl = PLAIN + SIDE; const o = V(q.at, Z, s * 0.35), L = 4.6 + (x ? 0 : 2.2), w = 0.95; const a = put(V(o, X, -w), [0, 0.1, s], CLOTH), b = put(V(o, X, w), [0, 0.1, s], CLOTH), d = put([o[0] + w * 0.8, o[1] - L * 0.55, o[2] + s * 0.5], [0, 0, s], CLOTH), e = put([o[0] - w * 0.9, o[1] - L * 0.55, o[2] + s * 0.5], [0, 0, s], CLOTH), f = put([o[0] + w * 0.7, o[1] - L, o[2] + s * 0.15], [0, -0.3, s], CLOTH), g = put([o[0] - w * 0.3, o[1] - L * 0.86, o[2] + s * 0.15], [0, -0.3, s], CLOTH); const l = [a, b, d, a, d, e, e, d, f, e, f, g]; for (let i = 0; i < 12; i += 3) out.idx.push(l[i], l[i + (s > 0 ? 2 : 1)], l[i + (s > 0 ? 1 : 2)]); } }
  return out.idx.length ? out : null;
}

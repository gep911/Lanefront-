// Empires Front, the view: elbow room.
// From where a battle is watched soldiers are drawn larger than life (view.js drawnScale), and in a melee, where the sim packs them shoulder
// to shoulder, they stood inside each other: a heap of arms and helmets nobody could tell apart (2026-12-26). So the pictures of those that
// stand too close push each other aside, a step or two, and come back when there is room. Only the picture: where a unit is, what it
// reaches and what hits it stay the sim's.
// Who walks gives way to who stands, and who stands stays where he is, or he would glide over the ground on still feet.
// (2026-12-27, "one red-blue heap; open body-wide gaps, stage duels":) two who fight each other stay within reach of a blow, round every such pair there is a gap to the next.
// r (view.js, one a unit): vs: the number of the one he fights hand to hand (-1: nobody); bx, by where the sim has it; ax, ay how far aside it is drawn; room: how much ground its picture takes (radius)
const CELL = 36, WIDE = CELL / 2.6, NEAR = 61 * 61, SLOTS = 8192, head = new Int32Array(SLOTS), RATE = 7, HOME = 1.1, FAR = 1.9, REST = 3, OUT = 30; // (RATE: how briskly they make room, a second; HOME: how strongly those on the march are drawn back; FAR: at most so many times its own room; REST: slower than that, field px a second, nobody who stands moves at all; WIDE: two with more room than that can be in each other's way from further off than the next cell; NEAR: who stands closer than that, squared, stands close by; OUT: how fast a picture draws in from where nobody can stand, field px a second)
const slot = (cx, cy) => (cx & 127) | (cy & 63) << 7; // (cells that share a slot are 128 columns or 64 rows apart: no two of those looked through for one unit)
// those of this picture (the first n of list), and what is reckoned with of each, in rows of numbers: a picture asks for some thousand pairs
const list = [], OF = 9, X = 0, Y = 1, DX = 2, DY = 3, ROOM = 4, STANDS = 5, VS = 6, ID = 7, MOB = 8; let n = 0, free = null, next = new Int32Array(512), A = new Float64Array(512 * OF); // (X, Y: where it is drawn; DX, DY: how far the others push it; VS, ID: whom he fights, who he is; MOB: how many stand close by)
let wide = 0, most = 0; // how many of them are wide, and the most room any of them has: the wide ones stand first in the list, and settle looks further round them (2026-12-28: the next cells alone lost giants abreast from sight and found them again, picture by picture, and they trembled)

export const crowd = {
  // ok(r, x, y): may this unit stand there
  begin(ok) { n = wide = most = 0; free = ok; },
  add(r, room, walks) { if (r.o.def && r.o.def.commander) room *= 1.55; r.room = room; // (round who leads there is room)
    r.stands = !walks; if (r.ax == null) r.ax = r.ay = 0; if (!(r.near >= 0)) r.near = 0; if (n < list.length) list[n] = r; else list.push(r); n++;
    if (room > WIDE) { if (room > most) most = room; list[n - 1] = list[wide]; list[wide++] = r; } },
  // k: how much larger than life they are drawn (0: at true size, nobody is moved)
  settle(dt, k) {
    if (list.length > n) list.length = n; if (!n || dt <= 0) return;
    const back = Math.exp(-dt * HOME), rate = 1 - Math.exp(-dt * RATE), rest = REST * REST * dt * dt, soon = Math.min(1, dt * 4);
    const still = k < 0.02; // (nobody is moved then, but how many stand close by is counted all the same: the rings go by it)
    if (next.length < n) { next = new Int32Array(n * 2); A = new Float64Array(n * 2 * OF); }
    const a = A, to = next; head.fill(-1);
    for (let i = 0, o = 0; i < n; i++, o += OF) {
      const r = list[i]; if (still) { r.ax *= back; r.ay *= back; }
      const x = a[o + X] = r.bx + r.ax, y = a[o + Y] = r.by + r.ay; a[o + DX] = a[o + DY] = a[o + MOB] = 0; a[o + ROOM] = r.room; a[o + STANDS] = r.stands ? 1 : 0; a[o + VS] = r.vs; a[o + ID] = r.o.id;
      const h = slot(Math.floor(x / CELL), Math.floor(y / CELL)); to[i] = head[h]; head[h] = i;
    }
    for (let i = 0, o = 0; i < n; i++, o += OF) {
      const x = a[o + X], y = a[o + Y], room = a[o + ROOM], stands = a[o + STANDS], vs = a[o + VS], id = a[o + ID], cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), round = i < wide ? Math.ceil((room + most) * 1.3 / CELL) : 1; let mob = 0;
      for (let gy = -round; gy <= round; gy++) for (let gx = -round; gx <= round; gx++) for (let j = head[slot(cx + gx, cy + gy)]; j > i; j = to[j]) { // (each pair once: in a cell the last one put in comes first)
        const q = j * OF; let dx = a[q + X] - x, dy = a[q + Y] - y; const other = a[q + ROOM], both = room + other, d2 = dx * dx + dy * dy; if (d2 >= both * both * 4.4) continue; // (4.4: 1.3 squared times 2.6, the farthest anybody counts)
        const want = both * (vs === a[q + ID] || a[q + VS] === id ? 0.86 : vs >= 0 || a[q + VS] >= 0 ? 1.3 : 1.06), w2 = want * want; if (d2 >= w2 * 2.6) continue; if (d2 < NEAR) { mob++; a[q + MOB]++; } if (still || d2 >= w2) continue; // (in a throng each one's ring is fainter: view.js)
        let d = Math.sqrt(d2); if (d < 0.01) { const w = (id * 2.39996) % 6.283; dx = Math.cos(w); dy = Math.sin(w); d = 1; }
        const push = (want - d) / d * rate, m = stands === a[q + STANDS] ? other * other / (room * room + other * other) : stands ? 0 : 1; // (of two alike the heavier one gives way less)
        a[o + DX] -= dx * push * m; a[o + DY] -= dy * push * m; a[q + DX] += dx * push * (1 - m); a[q + DY] += dy * push * (1 - m);
      }
      a[o + MOB] += mob;
    }
    for (let i = 0, o = 0; i < n; i++, o += OF) {
      const r = list[i], h = r.stands ? 1 : back; r.mob = a[o + MOB]; r.near += (r.mob - r.near) * soon; if (still) continue; let ax = r.ax * h + a[o + DX], ay = r.ay * h + a[o + DY]; const l = Math.sqrt(ax * ax + ay * ay), top = a[o + ROOM] * FAR;
      if (l > top) { ax *= top / l; ay *= top / l; }
      if (l > 1.5 && free && !free(r, r.bx + ax, r.by + ay)) { // (never into a cliff, a wall or the water: along it, or no further aside than it was. If its way has led the picture in there, it draws in at the pace of a run, no leap: its feet could not follow, and it sat down on its heels, 2026-12-28)
        if (free(r, r.bx + ax, r.by + r.ay)) ay = r.ay; else if (free(r, r.bx + r.ax, r.by + ay)) ax = r.ax;
        else { const w = free(r, r.bx + r.ax, r.by + r.ay) ? 1 : Math.max(0, 1 - OUT * dt / (Math.sqrt(r.ax * r.ax + r.ay * r.ay) + 1e-6)); ax = r.ax * w; ay = r.ay * w; }
      }
      const dx = ax - r.ax, dy = ay - r.ay; if (r.stands && dx * dx + dy * dy < rest) continue;
      r.ax = ax; r.ay = ay;
    }
  }
};

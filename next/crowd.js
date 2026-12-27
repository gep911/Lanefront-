// Empires Front, the view: elbow room.
// From where a battle is watched soldiers are drawn larger than life (view.js drawnScale), and in a melee, where the sim packs them shoulder
// to shoulder, they stood inside each other: a heap of arms and helmets nobody could tell apart (2026-12-26). So the pictures of those that
// stand too close push each other aside, a step or two, and come back when there is room. Only the picture: where a unit is, what it
// reaches and what hits it stay the sim's.
// Who walks gives way to who stands, and who stands stays where he is, or he would glide over the ground on still feet.
// r (view.js, one a unit): bx, by where the sim has it; ax, ay how far aside it is drawn; room: how much ground its picture takes (radius)
const CELL = 36, SLOTS = 1024, head = new Int32Array(SLOTS), RATE = 7, HOME = 1.1, FAR = 1.7, REST = 3; // (RATE: how briskly they make room, a second; HOME: how strongly those on the march are drawn back; FAR: at most so many times its own room; REST: slower than that, field px a second, nobody who stands moves at all)
const slot = (cx, cy) => (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & (SLOTS - 1);
// those of this picture (the first n of list), and what is reckoned with of each, in rows of numbers: a picture asks for some thousand pairs
const list = [], OF = 6, X = 0, Y = 1, DX = 2, DY = 3, ROOM = 4, STANDS = 5; let n = 0, free = null, next = new Int32Array(512), A = new Float64Array(512 * OF); // (X, Y: where it is drawn, DX, DY: how far the others push it)

export const crowd = {
  // ok(r, x, y): may this unit stand there
  begin(ok) { n = 0; free = ok; },
  add(r, room, walks) { r.room = room; r.stands = !walks; if (r.ax == null) r.ax = r.ay = 0; if (n < list.length) list[n] = r; else list.push(r); n++; },
  // k: how much larger than life they are drawn (0: at true size, nobody is moved)
  settle(dt, k) {
    if (list.length > n) list.length = n; if (!n || dt <= 0) return;
    const back = Math.exp(-dt * HOME), rate = 1 - Math.exp(-dt * RATE), rest = REST * REST * dt * dt;
    if (k < 0.02) { for (const r of list) { r.ax *= back; r.ay *= back; } return; }
    if (next.length < n) { next = new Int32Array(n * 2); A = new Float64Array(n * 2 * OF); }
    const a = A, to = next; head.fill(-1);
    for (let i = 0, o = 0; i < n; i++, o += OF) {
      const r = list[i], x = a[o + X] = r.bx + r.ax, y = a[o + Y] = r.by + r.ay; a[o + DX] = a[o + DY] = 0; a[o + ROOM] = r.room; a[o + STANDS] = r.stands ? 1 : 0;
      const h = slot(Math.floor(x / CELL), Math.floor(y / CELL)); to[i] = head[h]; head[h] = i;
    }
    for (let i = 0, o = 0; i < n; i++, o += OF) {
      const x = a[o + X], y = a[o + Y], room = a[o + ROOM], stands = a[o + STANDS], cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
      for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) for (let j = head[slot(cx + gx, cy + gy)]; j > i; j = to[j]) { // (each pair once: in a cell the last one put in comes first)
        const q = j * OF; let dx = a[q + X] - x, dy = a[q + Y] - y; const other = a[q + ROOM], want = room + other, d2 = dx * dx + dy * dy; if (d2 >= want * want) continue;
        let d = Math.sqrt(d2); if (d < 0.01) { const w = (list[i].o.id * 2.39996) % 6.283; dx = Math.cos(w); dy = Math.sin(w); d = 1; }
        const push = (want - d) / d * rate, m = stands === a[q + STANDS] ? other * other / (room * room + other * other) : stands ? 0 : 1; // (of two alike the heavier one gives way less)
        a[o + DX] -= dx * push * m; a[o + DY] -= dy * push * m; a[q + DX] += dx * push * (1 - m); a[q + DY] += dy * push * (1 - m);
      }
    }
    for (let i = 0, o = 0; i < n; i++, o += OF) {
      const r = list[i], h = r.stands ? 1 : back; let ax = r.ax * h + a[o + DX], ay = r.ay * h + a[o + DY]; const l = Math.sqrt(ax * ax + ay * ay), top = a[o + ROOM] * FAR;
      if (l > top) { ax *= top / l; ay *= top / l; }
      if (l > 1.5 && free && !free(r, r.bx + ax, r.by + ay)) { ax = r.ax * 0.7; ay = r.ay * 0.7; } // (never into a cliff, a wall or the water)
      const dx = ax - r.ax, dy = ay - r.ay; if (r.stands && dx * dx + dy * dy < rest) continue;
      r.ax = ax; r.ay = ay;
    }
  }
};

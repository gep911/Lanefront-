// Empires Front, the view: elbow room.
// From where a battle is watched soldiers are drawn larger than life (view.js drawnScale), and in a melee, where the sim packs them shoulder
// to shoulder, they stood inside each other: a heap of arms and helmets nobody could tell apart (2026-12-26). So the pictures of those that
// stand too close push each other aside, a step or two, and come back when there is room. Only the picture: where a unit is, what it
// reaches and what hits it stay the sim's.
// Who walks gives way to who stands, and who stands stays where he is, or he would glide over the ground on still feet.
// r (view.js, one a unit): bx, by where the sim has it; ax, ay how far aside it is drawn; room: how much ground its picture takes (radius)
const CELL = 36, SLOTS = 1024, head = new Int32Array(SLOTS), RATE = 7, HOME = 1.1, FAR = 1.7, REST = 3; // (RATE: how briskly they make room, a second; HOME: how strongly those on the march are drawn back; FAR: at most so many times its own room; REST: slower than that, field px a second, nobody who stands moves at all)
let next = new Int32Array(512), list = [], free = null;
const slot = (cx, cy) => (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & (SLOTS - 1);

export const crowd = {
  // ok(r, x, y): may this unit stand there
  begin(ok) { list.length = 0; free = ok; },
  add(r, room, walks) { r.room = room; r.stands = !walks; if (r.ax == null) r.ax = r.ay = 0; list.push(r); },
  // k: how much larger than life they are drawn (0: at true size, nobody is moved)
  settle(dt, k) {
    const n = list.length; if (!n || dt <= 0) return;
    const back = Math.exp(-dt * HOME), rate = 1 - Math.exp(-dt * RATE), rest = REST * REST * dt * dt;
    if (k < 0.02) { for (const r of list) { r.ax *= back; r.ay *= back; } return; }
    if (next.length < n) next = new Int32Array(n * 2);
    head.fill(-1);
    for (let i = 0; i < n; i++) {
      const r = list[i]; r.px2 = r.bx + r.ax; r.py2 = r.by + r.ay; r.gx2 = r.gy2 = 0;
      const h = slot(Math.floor(r.px2 / CELL), Math.floor(r.py2 / CELL)); next[i] = head[h]; head[h] = i;
    }
    for (let i = 0; i < n; i++) {
      const r = list[i], cx = Math.floor(r.px2 / CELL), cy = Math.floor(r.py2 / CELL);
      for (let gy = -1; gy <= 1; gy++) for (let gx = -1; gx <= 1; gx++) for (let j = head[slot(cx + gx, cy + gy)]; j >= 0; j = next[j]) {
        if (j <= i) continue; // (each pair once)
        const q = list[j]; let dx = q.px2 - r.px2, dy = q.py2 - r.py2; const want = r.room + q.room, d2 = dx * dx + dy * dy; if (d2 >= want * want) continue;
        let d = Math.sqrt(d2); if (d < 0.01) { const a = (r.o.id * 2.39996) % 6.283; dx = Math.cos(a); dy = Math.sin(a); d = 1; }
        const push = (want - d) / d * rate, m = r.stands === q.stands ? q.room * q.room / (r.room * r.room + q.room * q.room) : r.stands ? 0 : 1; // (of two alike the heavier one gives way less)
        r.gx2 -= dx * push * m; r.gy2 -= dy * push * m; q.gx2 += dx * push * (1 - m); q.gy2 += dy * push * (1 - m);
      }
    }
    for (let i = 0; i < n; i++) {
      const r = list[i], h = r.stands ? 1 : back; let ax = r.ax * h + r.gx2, ay = r.ay * h + r.gy2; const l = Math.hypot(ax, ay), top = r.room * FAR;
      if (l > top) { ax *= top / l; ay *= top / l; }
      if (l > 1.5 && free && !free(r, r.bx + ax, r.by + ay)) { ax = r.ax * 0.7; ay = r.ay * 0.7; } // (never into a cliff, a wall or the water)
      const dx = ax - r.ax, dy = ay - r.ay; if (r.stands && dx * dx + dy * dy < rest) continue;
      r.ax = ax; r.ay = ay;
    }
  }
};

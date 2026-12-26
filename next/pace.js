// Empires Front 3D view: Auto, the highest graphics level that still runs at 60 frames a second (GEP 2026-12-26: "Smooth 60 fps on
// a laptop"). A page cannot ask how busy the graphics card is, only how long its frames take, so:
//   - under 60 for a moment: one level down (two when it is far under)
//   - at 60 for a while: try the next level up. A frame takes 16.7 ms on a 60 Hz screen whether the card is half asleep or nearly
//     full, so only trying tells. A level that proved too heavy is tried again later and later
//   - two levels down and no quicker: it is not the card that holds the frames up (a processor busy with a thousand units, a 50 Hz
//     screen, a browser that saves the battery at 30): back to where it was, and that pace counts as good for a while
const SLOW = 18.6, GOOD = 17.6; // ms
export function createPace(top) {
  const again = new Array(top + 1).fill(0), fails = new Array(top + 1).fill(0); // for each level: when it may be tried again, how often it was too heavy
  let now = 0, avg = 16.7, slow = 0, quick = 0, settle = 1.5, from = null, tried = -1, best = 16.7, rest = 0, tests = 0;
  const change = (to, level) => { settle = 1.5; slow = quick = 0; return Math.max(0, Math.min(top, to)) === level ? level : Math.max(0, Math.min(top, to)); };
  return {
    get avg() { return avg; },
    // ms: how long the last frame took, level: what it was drawn at -> what to draw the next one at
    step(ms, level) {
      if (!(ms > 0) || ms > 250) return level; // (the page was hidden, or one long stop: neither says anything about the level)
      const dt = ms / 1000; now += dt; avg += (ms - avg) * (1 - Math.exp(-dt / 0.5));
      if (settle > 0) { settle -= dt; return level; } // (new pictures and shaders after a change)
      if (best > 16.7 && now >= rest) best = 16.7; else best = Math.min(best, avg);
      const good = Math.max(GOOD, best * 1.06), bad = Math.max(SLOW, best * 1.12);
      if (avg > bad) { slow += dt; quick = 0; } else if (avg < good) { quick += dt; slow = 0; if (quick > 2) from = null; if (quick > 20) tried = -1; if (quick > 60) fails[level] = 0; } else slow = Math.max(0, slow - dt);
      if (slow > (avg > 30 ? 0.7 : 1.5) && now >= rest) {
        if (from && (from.level - level >= 2 || !level) && avg > from.avg * 0.9) { // two levels down and no quicker
          const back = from.level; from = null; best = avg; rest = now + 30 * 2 ** Math.min(5, tests++); return change(back, level);
        }
        if (level > 0) {
          if (!from && level !== tried) from = { level, avg }; tried = -1; // (a level only tried is not one to come back to)
          again[level] = now + [15, 45, 120, 300][Math.min(3, fails[level]++)];
          return change(level - (avg > 45 && level > 1 ? 2 : 1), level);
        }
      }
      if (quick > (avg < 12 ? 3 : 8) && best < GOOD && level < top && now >= again[level + 1]) return change(tried = level + 1, level);
      return level;
    }
  };
}

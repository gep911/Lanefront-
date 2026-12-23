// Lanefront "next" renderer: the storm's sounds (storm.js asks for them): thunder after each lightning flash, a wind that swells
// with the gusts. Real recordings from assets/next/storm-sfx.json (tools/bake-storm-sfx.py), through the shared mixer's Effects
// bus (audio.js), quiet enough to sit under the battle (sfx.js).
const rnd = (a, b) => a + Math.random() * (b - a);

export function createStormSfx(url = new URL('../assets/next/storm-sfx.json', import.meta.url).href) {
  const A = window.LF_AUDIO, buf = {}; let ctx = null, pack = null, paused = false, off = false, wind = null, want = 0, last = -1;
  const bytes = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
  function decode() {
    if (!ctx || !pack) return; const P = pack; pack = null;
    for (const [k, c] of Object.entries(P.clips)) new Promise((ok, no) => { const p = ctx.decodeAudioData(bytes(c.mp3), ok, no); if (p && p.catch) p.catch(no); }).then(b => { buf[k] = c.loop ? join(b) : b; }).catch(e => console.warn('storm sound ' + k + ': ' + e));
  }
  // a loop: the last 2 seconds fade into the first 2 (a little is cut off both ends, where MP3 pads with silence)
  function join(b) {
    const sr = b.sampleRate, x = b.getChannelData(0), p = Math.round(sr * 0.1), m = sr * 2, n = b.length - 2 * p - m, o = ctx.createBuffer(1, n, sr), y = o.getChannelData(0);
    for (let i = 0; i < n; i++) { const w = i < m ? i / m : 1; y[i] = w < 1 ? x[p + i] * Math.sqrt(w) + x[p + n + i] * Math.sqrt(1 - w) : x[p + i]; }
    return o;
  }
  setTimeout(() => { if (!off) fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(p => { pack = p; decode(); }).catch(e => console.warn('storm sounds: ' + e)); }, 3000);
  if (A) { A.onReady(c => { ctx = c; decode(); }); if (A.onPause) A.onPause(p => { paused = p; set(); }); }
  const live = () => !off && ctx && ctx.state === 'running' && A.sfx;
  function chain(lp, pan) { const f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null; f.type = 'lowpass'; f.frequency.value = lp; f.connect(g); if (p) { p.pan.value = pan; g.connect(p); p.connect(A.sfx); } else g.connect(A.sfx); return { f, g }; }
  function set() {
    if (!live()) return; const v = paused ? 0 : want;
    if (!wind) { if (!buf.wind || !v) return; const c = chain(700, 0), s = ctx.createBufferSource(); s.buffer = buf.wind; s.loop = true; c.g.gain.value = 0; s.connect(c.f); s.start(); wind = { s, ...c }; }
    const t = ctx.currentTime; wind.g.gain.setTargetAtTime(v ? 0.04 + 0.34 * v * v : 0, t, 0.35); wind.f.frequency.setTargetAtTime(420 + 1500 * v, t, 0.4); wind.s.playbackRate.setTargetAtTime(0.86 + 0.24 * v, t, 0.6);
  }
  const api = {
    played: { thunder: 0 }, get state() { return { clips: Object.keys(buf), wind: wind ? +wind.g.gain.value.toFixed(3) : 0, want, paused }; }, // (tests)
    wind(v) { if (Math.abs(v - want) < 0.015 && wind) return; want = v; set(); },
    // k: how loud (0..1), near: the crack of a stroke close by, else a far roll; pan -1..1
    thunder(k, near, pan = 0) {
      if (!live() || paused) return; let n = 'near';
      if (!near || !buf.near) { let i = Math.floor(rnd(0, 3)); if (i === last) i = (i + 1) % 3; last = i; n = 'far' + i; }
      if (!buf[n]) return;
      const c = chain(near ? 1800 + 6000 * k : 900 + 700 * k, pan), s = ctx.createBufferSource(); s.buffer = buf[n]; s.playbackRate.value = rnd(0.86, 1.06); c.g.gain.value = (near ? 0.55 : 0.5) * k + 0.08; s.connect(c.f); s.start(); api.played.thunder++;
    },
    stop() { off = true; try { if (wind) wind.s.stop(); } catch (e) { /* stopped */ } wind = null; }
  };
  return api;
}

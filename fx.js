/* Lanefront prototype: visual effects (particles, decals, wrecks, screen shake). Purely cosmetic. */
(function (root) {
'use strict';
const MAXP = 2200;
let P = [], wrecks = [], shake = 0, near = () => 1, OY = 30, ALT = 30, scorch = null, sctx = null, fadeT = 0;
const rnd = (a, b) => a + Math.random() * (b - a);

function init(o) {
  OY = o.OY; ALT = o.ALT; if (o.near) near = o.near; // (near(x, y): 0..1, how much of a shake there reaches the view)
  scorch = document.createElement('canvas'); scorch.width = o.W; scorch.height = o.H;
  sctx = scorch.getContext('2d');
}
function reset() { P = []; wrecks = []; shake = 0; if (sctx) sctx.clearRect(0, 0, scorch.width, scorch.height); }
// kind: flash | fire | smoke | spark | debris | shock | dust | ember | trail
function add(p) {
  if (P.length >= MAXP) { if (p.kind === 'smoke' || p.kind === 'dust') return; P.shift(); }
  p.max = p.life; p.vx = p.vx || 0; p.vy = p.vy || 0; p.vz = p.vz || 0; p.z = p.z || 0;
  P.push(p);
}
function scorchMark(x, y, r, a) {
  if (!sctx) return;
  const g = sctx.createRadialGradient(x, y + OY, 0, x, y + OY, r);
  g.addColorStop(0, `rgba(20,16,10,${a})`); g.addColorStop(0.6, `rgba(30,24,14,${a * 0.6})`); g.addColorStop(1, 'rgba(30,24,14,0)');
  sctx.fillStyle = g; sctx.beginPath(); sctx.ellipse(x, y + OY, r, r * 0.6, 0, 0, 7); sctx.fill();
}

function explosion(x, y, z, size, opts) {
  opts = opts || {};
  const n = Math.min(40, 6 + size * 0.9);
  add({ kind: 'flash', x, y, z, r: size * 1.6, life: 0.12 });
  add({ kind: 'shock', x, y, z, r: size * 0.3, gr: size * 3.2, life: 0.35 });
  for (let i = 0; i < n * 0.7; i++) { const a = rnd(0, 7), sp = rnd(10, 40) * (size / 20); add({ kind: 'fire', x, y, z: z + rnd(0, 6), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: rnd(10, 40), r: rnd(3, 7) * (0.6 + size / 40), life: rnd(0.25, 0.55), drag: 3 }); }
  for (let i = 0; i < n * 0.6; i++) { const a = rnd(0, 7), sp = rnd(6, 26) * (size / 20); add({ kind: 'smoke', x: x + rnd(-4, 4), y: y + rnd(-3, 3), z: z + rnd(2, 10), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.4, vz: rnd(8, 22), r: rnd(4, 8) * (0.7 + size / 50), gr: rnd(8, 18), life: rnd(1.2, 2.6), drag: 1.5, shade: rnd(40, 80) }); }
  for (let i = 0; i < n * 0.5; i++) { const a = rnd(0, 7), sp = rnd(30, 110); add({ kind: 'debris', x, y, z: z + 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: rnd(40, 130), r: rnd(1, 2.4), life: rnd(0.6, 1.3), grav: 260, col: opts.debris || '#2a241a' }); }
  for (let i = 0; i < n * 0.6; i++) { const a = rnd(0, 7), sp = rnd(60, 180); add({ kind: 'spark', x, y, z: z + 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: rnd(20, 120), life: rnd(0.2, 0.5), grav: 200 }); }
  if (!z) scorchMark(x, y, size * 0.9, Math.min(0.55, 0.15 + size / 120));
  shake = Math.min(3, shake + size / 40 * near(x, y));
}

function onEvent(e, see) {
  if (!see(e)) return;
  switch (e.k) {
    case 'boom': {
      const size = Math.max(10, e.r || 20) * (e.dmg > 800 ? 1.5 : 1);
      if (e.type === 'energy') energyBurst(e.x, e.y, 0, size);
      else explosion(e.x, e.y, 0, size);
      break;
    }
    case 'hit': {
      if (e.deflect) { // ricochet: bright sparks bouncing off armor
        for (let i = 0; i < 5; i++) { const a = rnd(0, 7), sp = rnd(60, 160); add({ kind: 'spark', x: e.x, y: e.y, z: e.a + 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: rnd(30, 90), life: rnd(0.15, 0.35), grav: 220 }); }
      } else if (e.type === 'pen' && e.dmg > 80) {
        explosion(e.x, e.y, e.a + 6, Math.min(26, 8 + e.dmg / 40), { debris: '#3a3a30' });
      } else if (e.type === 'energy') {
        energyBurst(e.x, e.y, e.a + 8, Math.min(30, 4 + e.dmg / 50));
      } else if (e.type === 'aa') {
        explosion(e.x, e.y, e.a + 4, Math.min(18, 6 + e.dmg / 40));
      } else if (e.melee) {
        for (let i = 0; i < 3; i++) add({ kind: 'dust', x: e.x + rnd(-4, 4), y: e.y + rnd(-2, 2), z: 2, vz: rnd(5, 15), r: rnd(2, 4), gr: 6, life: rnd(0.4, 0.8), col: '120,100,70' });
        add({ kind: 'spark', x: e.x, y: e.y, z: 10, vx: rnd(-50, 50), vy: rnd(-20, 20), vz: rnd(20, 60), life: 0.2, grav: 200 });
      } else if (e.cls === 'arm' || e.cls === 'veh' || e.cls === 'str') {
        for (let i = 0; i < 2; i++) add({ kind: 'spark', x: e.x, y: e.y, z: e.a + 8, vx: rnd(-80, 80), vy: rnd(-30, 30), vz: rnd(20, 80), life: rnd(0.12, 0.25), grav: 200 });
      } else {
        add({ kind: 'dust', x: e.x + rnd(-3, 3), y: e.y + rnd(-2, 2), z: e.a + rnd(2, 8), vz: rnd(5, 15), r: 2, gr: 5, life: 0.4, col: '140,120,90' });
      }
      break;
    }
    case 'fire': {
      if (e.proj === 'shell' || e.proj === 'rocket' || e.big) {
        const dir = Math.sign(e.tx - e.x) || 1;
        for (let i = 0; i < 4; i++) add({ kind: 'smoke', x: e.x + dir * rnd(6, 14), y: e.y + rnd(-2, 2), z: e.a + 10, vx: dir * rnd(10, 30), vz: rnd(4, 14), r: rnd(3, 5), gr: 10, life: rnd(0.6, 1.2), drag: 2, shade: rnd(110, 150) });
        add({ kind: 'flash', x: e.x + dir * 12, y: e.y, z: e.a + 10, r: e.big ? 14 : 9, life: 0.07 });
      }
      break;
    }
    case 'death': {
      if (e.kind === 'building') {
        explosion(e.x, e.y, 6, e.hq ? 60 : 34, { debris: '#5a5040' });
        for (let i = 0; i < 4; i++) setTimeout(() => explosion(e.x + rnd(-18, 18), e.y + rnd(-10, 10), rnd(4, 20), rnd(14, 24)), i * 140);
        wrecks.push({ x: e.x, y: e.y, t: e.hq ? 30 : 14, big: true });
      } else if (e.fly) {
        // falling aircraft: a burning body that trails smoke and explodes on the ground
        add({ kind: 'faller', x: e.x, y: e.y, z: e.a, vx: e.face * rnd(30, 60), vy: rnd(-8, 8), vz: 10, life: 3, grav: 60, r: e.r });
        explosion(e.x, e.y, e.a, 12);
      } else if (e.cls === 'arm' || e.cls === 'veh') {
        if (e.kt === 'pierce' || e.kt === 'blade') { for (let i = 0; i < 5; i++) add({ kind: 'smoke', x: e.x + rnd(-6, 6), y: e.y, z: rnd(4, 10), vz: rnd(8, 16), r: rnd(3, 6), gr: 10, life: rnd(1, 2), shade: 90 }); } // knocked out, no fireball
        else if (e.kt === 'energy') energyBurst(e.x, e.y, 10, 20);
        else explosion(e.x, e.y, 6, e.cls === 'arm' ? 30 : 22, { debris: '#3a3a30' });
        wrecks.push({ x: e.x, y: e.y, t: 10, big: e.cls === 'arm', hull: true, age: e.age });
      } else {
        for (let i = 0; i < 6; i++) add({ kind: 'dust', x: e.x + rnd(-5, 5), y: e.y + rnd(-3, 3), z: rnd(0, 6), vx: rnd(-10, 10), vz: rnd(4, 14), r: rnd(2, 4), gr: 8, life: rnd(0.6, 1.1), col: '110,95,70' });
        if (e.kt === 'energy') energyBurst(e.x, e.y, 8, 10);
      }
      break;
    }
  }
}
function energyBurst(x, y, z, size) {
  add({ kind: 'flash', x, y, z, r: size * 1.4, life: 0.15, col: '255,210,120' });
  add({ kind: 'shock', x, y, z, r: size * 0.2, gr: size * 2.5, life: 0.3, col: '255,220,150' });
  for (let i = 0; i < 10; i++) { const a = rnd(0, 7), sp = rnd(40, 140); add({ kind: 'ember', x, y, z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.5, vz: rnd(10, 60), life: rnd(0.3, 0.7), grav: 40, drag: 2 }); }
  if (!z) scorchMark(x, y, size * 0.7, 0.3);
}

function update(dt) {
  if (dt <= 0) return;
  shake *= Math.pow(0.02, dt);
  if (shake < 0.05) shake = 0;
  for (const p of P) {
    p.life -= dt;
    if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; p.vz *= k; }
    if (p.grav) p.vz -= p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.z < 0) { p.z = 0; if (p.kind === 'debris') { p.vz *= -0.3; p.vx *= 0.5; p.vy *= 0.5; } else if (p.kind === 'spark' || p.kind === 'ember') p.life = Math.min(p.life, 0.05); }
    if (p.kind === 'faller') {
      if (Math.random() < 0.8) add({ kind: 'smoke', x: p.x, y: p.y, z: p.z, vz: 4, r: 3, gr: 10, life: 1.4, shade: 50 });
      if (Math.random() < 0.5) add({ kind: 'fire', x: p.x, y: p.y, z: p.z, r: 3, life: 0.25 });
      if (p.z <= 0) { p.life = 0; explosion(p.x, p.y, 0, 18 + p.r); wrecks.push({ x: p.x, y: p.y, t: 6 }); }
    }
  }
  P = P.filter(p => p.life > 0);
  for (const w of wrecks) {
    w.t -= dt;
    if (Math.random() < dt * (w.big ? 14 : 8)) add({ kind: 'smoke', x: w.x + rnd(-4, 4), y: w.y + rnd(-2, 2), z: 8, vx: rnd(4, 10), vz: rnd(10, 20), r: rnd(3, 5), gr: rnd(12, 20), life: rnd(1.6, 2.6), drag: 0.6, shade: rnd(30, 60) });
    if (w.t > 3 && Math.random() < dt * 10) add({ kind: 'fire', x: w.x + rnd(-6, 6), y: w.y + rnd(-3, 3), z: rnd(2, 8), vz: rnd(8, 18), r: rnd(2, 4), life: rnd(0.25, 0.5) });
  }
  wrecks = wrecks.filter(w => w.t > 0);
  fadeT += dt;
  if (fadeT > 1.5 && sctx) { fadeT = 0; sctx.globalCompositeOperation = 'destination-out'; sctx.fillStyle = 'rgba(0,0,0,0.03)'; sctx.fillRect(0, 0, scorch.width, scorch.height); sctx.globalCompositeOperation = 'source-over'; }
}

// Ground layer: scorch marks and wreck hulls, drawn right after the terrain.
function drawGround(ctx) {
  if (scorch) ctx.drawImage(scorch, 0, 0);
  for (const w of wrecks) if (w.hull) {
    const a = Math.min(1, w.t / 3);
    ctx.globalAlpha = a; ctx.fillStyle = '#1e1c17';
    ctx.fillRect(w.x - 14, w.y + OY - 8, 28, 10); ctx.beginPath(); ctx.arc(w.x, w.y + OY - 10, 6, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
}
// Top layer: particles over units.
function drawTop(ctx) {
  for (const p of P) {
    const k = p.life / p.max, x = p.x, y = p.y + OY - p.z;
    switch (p.kind) {
      case 'smoke': { const r = p.r + p.gr * (1 - k); const s = p.shade | 0; ctx.fillStyle = `rgba(${s},${s},${s - 5},${0.45 * k})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); break; }
      case 'dust': { const r = p.r + p.gr * (1 - k); ctx.fillStyle = `rgba(${p.col},${0.4 * k})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); break; }
      case 'debris': ctx.fillStyle = p.col; ctx.fillRect(x - p.r / 2, y - p.r / 2, p.r, p.r); break;
      case 'faller': ctx.fillStyle = '#222'; ctx.save(); ctx.translate(x, y); ctx.rotate(p.vx > 0 ? 0.5 : -0.5); ctx.fillRect(-p.r, -2, p.r * 2, 4); ctx.restore(); break;
    }
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const p of P) {
    const k = p.life / p.max, x = p.x, y = p.y + OY - p.z;
    switch (p.kind) {
      case 'flash': { const g = ctx.createRadialGradient(x, y, 0, x, y, p.r); const c = p.col || '255,235,170'; g.addColorStop(0, `rgba(255,255,240,${k})`); g.addColorStop(0.4, `rgba(${c},${0.7 * k})`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, p.r, 0, 7); ctx.fill(); break; }
      case 'fire': { const r = p.r * (0.4 + 0.6 * k); ctx.fillStyle = `rgba(255,${(90 + 140 * k) | 0},${(30 * k) | 0},${0.85 * k})`; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); break; }
      case 'spark': { ctx.strokeStyle = `rgba(255,230,150,${k})`; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - p.vx * 0.03, y - (p.vy - p.vz) * 0.03); ctx.stroke(); break; }
      case 'ember': { ctx.fillStyle = `rgba(255,200,110,${k})`; ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill(); break; }
      case 'shock': { const r = p.r + p.gr * (1 - k); ctx.strokeStyle = `rgba(${p.col || '255,220,170'},${0.5 * k})`; ctx.lineWidth = 2 * k + 0.5; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.55, 0, 0, 7); ctx.stroke(); break; }
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}
// Trails behind projectiles in flight.
function trail(x, y, z, kind) {
  if (kind === 'rocket') add({ kind: 'smoke', x, y, z, vz: 3, r: 1.8, gr: 6, life: 0.7, shade: 170 });
  else if (kind === 'shell' && Math.random() < 0.3) add({ kind: 'smoke', x, y, z, vz: 2, r: 1, gr: 3, life: 0.35, shade: 150 });
}
const calm = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
function shakeOffset() { return shake && !calm ? [(Math.random() * 2 - 1) * shake, (Math.random() * 2 - 1) * shake] : [0, 0]; }

root.FX = { init, reset, onEvent, update, drawGround, drawTop, trail, shakeOffset, count: () => P.length };
})(window);

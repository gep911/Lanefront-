// Empires Front 3D view: the shadow of smoke (GEP 2026-12-26: "soft shadows ... as realistic as possible"). A burning wreck's column,
// the cloud a bomb leaves, a battery's powder smoke: each keeps some of the sun off what lies behind it, a soft shade that drifts with
// it. The cards the smoke is drawn with (toon.js) are drawn once more, as round, soft clouds, into a small map as the sun sees them,
// in the same box as the sun's shadow map (light.js SHADE): how much smoke there is, and how far along the sun's way it hangs.
// finish.js reads the map once for every pixel, where it works out the sun, so a hundred columns cost as much as one; nothing is drawn
// or read while there is no smoke. View only.
import * as THREE from 'three/webgpu';
import { Fn, If, abs, attribute, clamp, dot, exp, float, max, mix, positionGeometry, renderGroup, smoothstep, step, texture, uniform, varying, varyingProperty, vec2, vec4 } from 'three/tsl';
import { SHADE, inShade } from './light.js';

const SIZE = 512, THICK = 0.62, LEAST = 0.38; // the map; how much light one full card takes; as dark as it gets (whoever fights under it is still seen)
const rt = new THREE.RenderTarget(SIZE, SIZE, { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false }); rt.texture.name = 'SmokeShade'; rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
const map = texture(rt.texture);
export const SMOKE = { on: uniform(0).setGroup(renderGroup) };
// how much of the sun comes through the smoke to a spot; s: where that spot lies in the shadow map (inShade)
export const throughSmoke = s => {
  const out = float(1).toVar();
  If(SMOKE.on.greaterThan(0), () => {
    const v = map.sample(s.xy).level(0).toVar(), behind = s.z.sub(v.g.div(max(v.r, 1e-4))).mul(SHADE.size.z); // (behind: how far past the smoke it lies, world px. Dust on the ground shades nothing)
    out.assign(mix(float(1), max(exp(v.r.negate()), LEAST), smoothstep(3, 32, behind)));
  });
  return out;
};

export function createSmokeShade(renderer) {
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); let cards = null, mesh = null;
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); m.name = 'SmokeShade'; m.fog = false; m.forceSinglePass = true;
  // (toon.js: G.x what it is made of, x 2: only smoke, dust and blasts throw a shade, no flame, flash or spark. A where and how high, B.w how solid, C.y how wide for its height, C.z how hot, C.w how far eaten away, F.y where it hangs on its point)
  const A = attribute('tA', 'vec4'), B = attribute('tB', 'vec4'), C = attribute('tC', 'vec4'), G = attribute('tF', 'vec4'), Q = attribute('tG', 'vec4'), k = varyingProperty('float', 'vSmK'), z = varyingProperty('float', 'vSmZ');
  m.vertexNode = Fn(() => {
    const s = inShade(A.xyz.add(vec4(0, G.y.mul(A.w), 0, 0).xyz)).toVar(), wide = A.w.mul(clamp(abs(C.y), 0.6, 1.6));
    z.assign(s.z); k.assign(B.w.mul(smoothstep(1.02, 0.4, C.w)).mul(clamp(C.z.mul(1.6).oneMinus(), 0, 1)).mul(THICK).mul(step(Q.x, 3.99).add(step(10, Q.x).mul(step(Q.x, 15.99))))); // (fire gives light, it takes none)
    const p = s.xy.add(positionGeometry.xy.mul(wide).div(SHADE.size.xy)); return vec4(p.x.mul(2).sub(1), p.y.mul(-2).add(1), 0.5, 1);
  })();
  const e = varying(positionGeometry.xy.mul(2), 'vSmE');
  m.colorNode = Fn(() => { const q = max(dot(e, e).oneMinus(), 0), d = k.mul(q).mul(q.mul(0.5).add(0.5)).toVar(); return vec4(d, d.mul(z), 0, 1); })();
  return {
    rt,
    // the mesh of the cards (fx.js `cards`)
    of(c) { if (mesh) scene.remove(mesh); cards = c; mesh = new THREE.Mesh(c.geometry, m); mesh.name = 'smokeShade'; mesh.frustumCulled = false; scene.add(mesh); },
    // on: the graphics level has it. After the shadow map's box is set (light.js fit)
    render(on) {
      const any = !!(on && cards && cards.visible && cards.geometry.instanceCount); SMOKE.on.value = any ? 1 : 0; if (!any) return;
      renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
    },
    dispose() { rt.dispose(); m.dispose(); }
  };
}

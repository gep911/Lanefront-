// Empires Front 3D view: the battle's picture as far as it is drawn, for whatever is drawn after it. The solid things come first
// (light.js); how far away each pixel is, how much sun and open sky it gets and the fog before it are worked out from that
// (finish.js, mist.js); then water, smoke, fire and the player's marks are drawn over it and can look things up here.
// On the model boards nothing of this exists: there three.js draws in its ordinary way (`inBattle` is false).
import * as THREE from 'three/webgpu';
import { Fn, cameraFar, cameraNear, ivec2, mix, perspectiveDepthToViewZ, renderGroup, screenCoordinate, screenUV, texture, uniform, vec4, viewportDepthTexture } from 'three/tsl';

const all = (v, t) => uniform(v, t).setGroup(renderGroup); // (one buffer shared by every material, written once a pass)
const battle = new WeakSet();
export const markBattle = renderer => battle.add(renderer), inBattle = builder => battle.has(builder.renderer);

// the camera, for passes that are only a rectangle: they have none of their own
export const V = {
  eye: all(new THREE.Vector3()), fwd: all(new THREE.Vector3(0, 0, -1)), // where it is and which way it looks
  right: all(new THREE.Vector3(1, 0, 0)), up: all(new THREE.Vector3(0, 1, 0)), // half the picture's width and height, one world px away
  lens: all(new THREE.Vector4(4, 9000, 8996, 1)),   // near x far, far, far - near; how many half-size pixels a world px covers at distance 1
  size: all(new THREE.Vector4(1, 1, 1, 1)), half: all(new THREE.Vector4(1, 1, 1, 1)), // the picture's size and the half-size one's: width, height, and 1 / each
  frame: all(0) // counts up (the film grain)
};
// the way from the eye through a spot of the picture (uv: 0 .. 1, y down), one long along the middle axis; the place at distance z
export const rayAt = uv => V.fwd.add(V.right.mul(uv.x.mul(2).sub(1))).add(V.up.mul(uv.y.mul(-2).add(1)));
export const spotAt = (uv, z) => V.eye.add(rayAt(uv).mul(z));

const RT = o => ({ depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
const FAR = { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
export const target = (name, o = {}) => { const t = new THREE.RenderTarget(4, 4, RT(o)); t.texture.name = name; return t; };
// what later passes read. (Made once: the pictures in them change their size, not their identity)
export const PIC = {
  far: target('far', FAR), far2: target('far2', FAR), // how far away each pixel is, along the middle axis (world px); at full and at half size
  veil: target('veil', { type: THREE.UnsignedByteType }), // half size: r how much sun, g how much open sky (corners and contact are shaded), b the sun in the air above
  air: target('air'),                                 // half size: the fog before each pixel: rgb its light, a what still comes through it
  under: target('under')                              // half size: the picture without water and smoke, for the water to bend and mirror
};
const node = {}; export const pic = k => node[k] || (node[k] = texture(PIC[k].texture));
export const load = (k, p) => pic(k).load(p);         // one texel (no filter)

// how far away the solid thing behind this pixel is (glows and smoke fade out where they would cut into it)
export const behind = () => Fn(builder => inBattle(builder) ? load('far', ivec2(screenCoordinate.xy)).r : perspectiveDepthToViewZ(viewportDepthTexture().x, cameraNear, cameraFar).negate())();
// the fog before this pixel, for things that lie on the ground or the water (a colour in, the same colour seen through the fog out)
export const FOGGY = all(1); // (0: a test without fog)
export const fogHere = c => Fn(builder => { if (!inBattle(builder)) return vec4(c); const a = mix(vec4(0, 0, 0, 1), pic('air').sample(screenUV), FOGGY).toVar(), q = vec4(c); return vec4(q.rgb.mul(a.a).add(a.rgb), q.a); })();

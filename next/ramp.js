// Empires Front 3D view: small sums for the shaders of the land and of what stands on it, made so that a graphics card has little to do. (GEP's card, the fastest there is, drew a battle of
// 500 at 58 pictures a second, 2026-12-27: three quarters of it went into the colours of ground, yards and houses.) They look like what they stand for; nobody sees which was taken.
import { dFdx, dFdy, float, fract, normalWorld, screenCoordinate, uint } from 'three/tsl';

// in place of smoothstep(a, b, x): a straight ramp with the same middle and the same steepness there, a third shorter. One step of the card instead of four. a, b: numbers (b may be the smaller one)
export const ramp = (a, b, x) => { const w = (b - a) * 2 / 3, k = 1 / w; return float(x).mul(k).add(0.5 - (a + b) / 2 * k).clamp(0, 1); };
// c + each [node, number] times its number: one step a term
export const sum = (c, ...p) => p.reduce((s, [n, k]) => s.add(k === 1 ? n : n.mul(k)), float(c));
// the ramp over such a sum: its slope is worked into the numbers
export const rampSum = (a, b, c, ...p) => { const w = (b - a) * 2 / 3, k = 1 / w, l = p.length - 1; return p.reduce((s, [n, q], i) => i === l ? s.add(n.mul(q * k)).clamp(0, 1) : s.add(n.mul(q * k)), float(c * k + 0.5 - (a + b) / 2 * k)); };
// The middle of a number over the four pixels that a card works on together. Whoever picks one of two layings of a picture by it picks the same one for all four, so the card still knows how fine to read it
// without being told (a read that is told costs several). f: which of the four a pixel is; its own change says which way up the picture stands (in WebGL 2 it may be either)
export const quad = v => { const f = fract(screenCoordinate.xy.mul(0.5)), a = v.add(dFdx(v).mul(f.x.mul(-2).add(1))).toVar(); return a.add(dFdy(a).mul(f.y.mul(-2).add(1)).mul(dFdy(f.y).mul(2))); };
// Tells the light (light.js) which way a spot faces, in the world's directions, at the end of the Fn that works its colour out. The usual way, a material's normalNode, goes round by the camera's directions and back, which costs a
// weak card some seventy cycles more in every pixel. n: of length 1. In the battle only: elsewhere three.js wants its normalNode
export const faces = n => normalWorld.assign(n);
// one of the whole numbers that lie packed in one (up to 16 million, never below 0): from: its first bit, n: how many bits it has. Two steps of the card where the same with floor and mod takes six, and there are corners by the million
export const packed = (v, from, n = 1) => float(uint(v.add(0.5)).shiftRight(uint(from)).bitAnd(uint((1 << n) - 1)));

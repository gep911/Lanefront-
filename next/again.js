// Lanefront "next" renderer: what is drawn again and again. A big battle hands some 250 models to the graphics card for one picture (one
// draw a kind of thing, however many copies: rig.js), half of them for the sun's shadows, and before each draw three.js looks everything up
// afresh: the shader and whether it is still the right one, every texture, every number the shader reads. 15 to 20 microseconds a draw on
// a laptop, a third of all the time a picture took there (2026-12-26). From one picture to the next none of it changes but the list of the
// copies. So: of all the pools that share a shader the first one in a pass goes three.js's way, and with it whatever they have in
// common goes to the card (the camera, the sun, the time, the pictures on the models); the others hand over their new copies and are drawn.
//
// It holds for pools alone (mesh.steady: they stand at the origin, each copy brings its own place), whose shaders read nothing that is
// the mesh's own but where it stands. A pool goes three.js's way again as soon as its material, its geometry or a texture is another one,
// or some of its corners are gone from the card: two pools of one model share them, and when one of the two grows or goes, three.js takes
// them off the card for both (three.js's way brings them back; drawn without them, the whole picture failed and the view fell back to
// WebGL 2).
// (three.js 0.187 internals; where they are missing everything goes three.js's way. tools/browser-tests/webgpu.js `spared` draws a battle
// with every such draw gone over by three.js after all, and says what it would have done differently.)
import * as THREE from 'three/webgpu';

const still = new THREE.Matrix4();
export function createAgain(renderer) {
  const B = renderer.backend, N = renderer._nodes, G = renderer._geometries, A = renderer._attributes, info = renderer.info, card = !!(B && B.isWebGPUBackend);
  if (!B || !B.draw || !N || !G || !G.updateAttribute || !A || !A.has || !('disposeVersion' in A) || !('_currentRenderContext' in renderer)) return null;
  const own = B.draw; let drawn = null, draws = 0;
  B.draw = function (ro, i) { drawn = ro; draws++; return own.call(B, ro, i); };
  // does a shader read nothing of the mesh's own but its place, how clear it is and from where on its picture counts as a hole?
  const plain = ro => {
    const st = ro.getNodeBuilderState(), fixed = new Set(); if (st.updateBeforeNodes.length || st.updateAfterNodes.length) return false;
    for (const n of st.updateNodes) if (n.property === 'opacity' || n.property === 'alphaTest') fixed.add(n.node);
    for (const g of ro.getBindings()) for (const b of g.bindings) {
      if (b.isSampledTexture || b.isSampler) continue; if (!b.groupNode) return false; if (b.groupNode.shared) continue; if (!b.isNodeUniformsGroup) return false;
      for (const u of b.uniforms) { const n = u.nodeUniform.node, v = n.value; if (!fixed.has(n) && !(v && (v.isMatrix4 || v.isMatrix3))) return false; }
    }
    return true;
  };
  // after a pool was drawn three.js's way: what to go by next time
  function learn(o, material, geometry, call) {
    const ro = drawn, st = ro.getNodeBuilderState(); let S = st.again;
    if (!S) S = st.again = { call: 0, turn: 1, ok: plain(ro), seen: [] }; // (one for each shader: the pass it was last used in, how often its textures were others, those it had)
    if (!S.ok || !o.matrixWorld.equals(still)) return;
    let n = 0, same = true; for (const g of ro.getBindings()) for (const b of g.bindings) { const k = b.isSampledTexture ? b.generation : b.isSampler ? b.samplerKey : null; if (k === null) continue; if (S.seen[n] !== b.texture || S.seen[n + 1] !== k) { same = false; S.seen[n] = b.texture; S.seen[n + 1] = k; } n += 2; }
    if (!same) S.turn++; S.call = call;
    let r = o.again; while (r && r.context !== ro.context) r = r.next;
    if (!r) o.again = r = { next: o.again || null, context: ro.context, ro: null, S: null, turn: 0, material: null, version: 0, opacity: 1, hole: 0, geometry: null, list: [], bufs: [], vers: [], index: null, iv: 0, gone: 0 };
    if (r.ro !== ro) { const gone = ro.onDispose; ro.onDispose = () => { r.ro = null; if (gone) gone(); }; r.ro = ro; }
    r.S = S; r.turn = S.turn; r.material = material; r.version = material.version; r.opacity = material.opacity; r.hole = material.alphaTest; r.geometry = geometry;
    r.list = ro.getAttributes(); r.bufs = r.list.map(a => a.isInterleavedBufferAttribute ? a.data : a); r.vers = r.bufs.map(b => b.version); r.index = geometry.index; r.iv = r.index ? r.index.version : 0; r.gone = A.disposeVersion;
  }
  // is all it is drawn from still on the card? (asked again only when something has been taken off it since: three.js counts that)
  function there(r) { if (r.index && !A.has(r.index)) return false; for (const b of r.bufs) if (!A.has(b)) return false; r.gone = A.disposeVersion; return true; }
  const Q = {
    on: true, drawn: 0, // (drawn: how many draws were spared the checks so far)
    // in the place of renderer.renderObject (setRenderObjectFunction)
    draw(o, scene, camera, geometry, material, group, lights, clip, pass) {
      if (!Q.on || !o.steady || group || (!card && scene.overrideMaterial)) { renderer.renderObject(o, scene, camera, geometry, material, group, lights, clip, pass); return; }
      const call = info.calls, context = renderer._currentRenderContext; let r = o.again; while (r && r.context !== context) r = r.next;
      if (r && r.ro && r.S.call === call && r.turn === r.S.turn && r.geometry === geometry && r.material === material && r.version === material.version && r.opacity === material.opacity && r.hole === material.alphaTest && (r.gone === A.disposeVersion || there(r))) {
        if (Q.doubt) Q.doubt(r, () => renderer.renderObject(o, scene, camera, geometry, material, group, lights, clip, pass)); else Q.swift(r); Q.drawn++; return;
      }
      draws = 0; renderer.renderObject(o, scene, camera, geometry, material, group, lights, clip, pass); if (draws === 1) learn(o, material, geometry, call); // (not drawn: its shader is still being made. Twice: see-through, its back and its front)
    },
    swift(r) {
      const { ro, list, bufs, vers, index } = r; for (let i = 0; i < bufs.length; i++) if (vers[i] !== bufs[i].version) { G.updateAttribute(list[i], 1); vers[i] = bufs[i].version; } // (1: corners or copies, 2: which corners make a triangle)
      if (index && r.iv !== index.version) { G.updateAttribute(index, 2); r.iv = index.version; }
      B.draw(ro, info); // (whoever counts what is drawn sees it here as well: browser-tests/vanish.js)
    },
    doubt: null
  };
  return Q;
}

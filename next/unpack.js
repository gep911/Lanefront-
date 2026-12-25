// Lanefront "next" renderer: a model pack's JSON taken apart in a worker.
// A pack is 10 to 30 MB of JSON, nearly all of it pictures and meshes as base64. Read on the game's own thread each one stopped the
// game for about a tenth of a second, several one after another whenever an army moved up an Age. The worker reads it and hands
// the pictures ({ type, u8 }) and meshes (Uint8Array) over as bytes, without a copy. Where a page may not start workers the
// pack is read here as before, and its base64 stays text: bytes() and atlas.js take both.
const KEYS = ['anim', 'seats', 'b64', 'farb64', 'col']; // the packs' base64 fields (the pictures are data: URLs)
const unb64 = (s) => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
// long work in slices: await the function between two steps, and every `ms` it lets the game draw a frame
export const slices = (ms = 5) => { let t = performance.now(); return () => (performance.now() - t < ms ? null : new Promise(ok => setTimeout(() => { t = performance.now(); ok(); }))); };
export const bytes = (v) => (typeof v === 'string' ? unb64(v) : v); // (a whole buffer of its own: other array types can sit on it)
export const pictureOf = (v) => { if (typeof v !== 'string') return v; const i = v.indexOf(','); return { type: v.slice(5, v.indexOf(';')), u8: unb64(v.slice(i + 1)) }; };

const SRC = `const KEYS = new Set(${JSON.stringify(KEYS)}); const unb64 = ${unb64};
const pictureOf = ${pictureOf};
onmessage = ({ data: { id, buf } }) => {
  try {
    const P = JSON.parse(new TextDecoder().decode(buf)), give = [];
    const walk = (o) => { for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v === 'string') { if (v.startsWith('data:')) { o[k] = pictureOf(v); give.push(o[k].u8.buffer); } else if (KEYS.has(k)) { o[k] = unb64(v); give.push(o[k].buffer); } }
      else if (v && typeof v === 'object') walk(v);
    } };
    walk(P); postMessage({ id, P }, give);
  } catch (e) { postMessage({ id, err: String(e && e.message || e) }); }
};
postMessage({ up: 1 });`;
const asked = new Map(); let worker = null, ids = 0, rest = 0, using = 0; // worker: a promise of one, or of null where there can be none; using: packs on their way through unpack()
function start() {
  return new Promise(ok => {
    let w; const no = () => { ok(null); for (const q of asked.values()) q({ err: 'the pack reader stopped' }); asked.clear(); };
    try { w = new Worker(URL.createObjectURL(new Blob([SRC], { type: 'text/javascript' }))); } catch (e) { return no(); }
    w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); no(); }; const late = setTimeout(no, 5000);
    w.onmessage = ({ data }) => { if (data.up) { clearTimeout(late); return ok(w); } const q = asked.get(data.id); asked.delete(data.id); if (q) q(data); };
  });
}
// the response of a pack's fetch -> the pack
export async function unpack(res) {
  if (typeof Worker === 'undefined') return res.json();
  clearTimeout(rest); using++; let w = null, r;
  try {
    let buf; [w, buf] = await Promise.all([worker || (worker = start()), res.arrayBuffer()]);
    if (!w) return JSON.parse(new TextDecoder().decode(buf));
    r = await new Promise(ok => { const id = ++ids; asked.set(id, ok); w.postMessage({ id, buf }, [buf]); });
  } finally { // the worker rests once no pack needs it (it sits on the last pack's memory). One still downloading does: on a slow line that takes longer than these 20 s
    using--; clearTimeout(rest); if (w && !using) rest = setTimeout(() => { worker = null; w.terminate(); }, 20000);
  }
  if (r.err) throw new Error(r.err);
  return r.P;
}

// Lanefront "next" renderer: a model pack fetched and taken apart in a worker.
// A pack is 10 to 30 MB of JSON, nearly all of it pictures and meshes as base64. Read on the game's own thread each one stopped the
// game for about a tenth of a second, several one after another whenever an army moved up an Age. The worker reads it and hands
// the pictures ({ type, u8 }) and meshes (Uint8Array) over as bytes, without a copy. Where a page may not start workers the
// pack is read here as before, and its base64 stays text: bytes() and atlas.js take both.
// The public site has its packs packed (tools/pack-models.js: <pack>.pack for <pack>.json, two fifths smaller, GitHub Pages holds
// 1 GB), and says so with window.LF_PACKED. The same pictures and meshes come out, byte for byte, as bytes either way.
const KEYS = ['anim', 'seats', 'b64', 'farb64', 'col']; // the packs' base64 fields (the pictures are data: URLs)
const unb64 = (s) => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
// long work in slices: await the function between two steps, and every `ms` it lets the game draw a frame
export const slices = (ms = 5) => { let t = performance.now(); return () => (performance.now() - t < ms ? null : new Promise(ok => setTimeout(() => { t = performance.now(); ok(); }))); };
export const bytes = (v) => (typeof v === 'string' ? unb64(v) : v); // (a whole buffer of its own: other array types can sit on it)
export const pictureOf = (v) => { if (typeof v !== 'string') return v; const i = v.indexOf(','); return { type: v.slice(5, v.indexOf(';')), u8: unb64(v.slice(i + 1)) }; };

// A packed pack: 'LFP1', the length of the head, the head (JSON, deflated), the pictures' files one after another as they are, then
// every mesh and animation in one deflated stream. The head: P the pack with '@p3' (picture 3) and '@b17' (block 17) where those go,
// pics [type, length], bins: a block's sections [group, bytes a number, columns, rows, how]. A section is a table of numbers; the
// stream has them group by group (all the models' positions, then all their normals ...), column by column, low bytes before high
// ones, which is what makes them small. how: 0 as they are, 1 each as the step from the row above, 2 (corner lists) counted down
// from the highest corner so far. Steps are folded, small ones either way to small numbers: 0 -1 1 -2 2 -> 0 1 2 3 4.
// Whole in itself: the worker gets it as text, tools/pack-models.js checks every pack with it.
export async function openPacked(buf) {
  const inflate = async (a) => new Uint8Array(await new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const u8 = new Uint8Array(buf); let o = 8 + new DataView(buf).getUint32(4, true);
  const H = JSON.parse(new TextDecoder().decode(await inflate(u8.subarray(8, o))));
  const pics = H.pics.map(([type, n]) => { o += n; return { type, u8: u8.slice(o - n, o) }; }), S = await inflate(u8.subarray(o));
  const groups = [], bins = H.bins.map(B => {
    const b = new Uint8Array(B.reduce((n, [, w, cols, rows]) => n + w * cols * rows, 0)); let at = 0;
    for (const [g, w, cols, rows, how] of B) { (groups[g] || (groups[g] = [])).push({ b, at, w, cols, rows, how }); at += w * cols * rows; }
    return b;
  });
  let s = 0;
  for (const G of groups) for (let c = 0; c < G[0].cols; c++) for (let p = 0; p < G[0].w; p++) for (const { b, at, w, cols, rows } of G) {
    for (let k = at + c * w + p, row = w * cols, end = at + row * rows; k < end; k += row) b[k] = S[s++];
  }
  for (const { b, at, w, cols, rows, how } of groups.flat()) {
    if (!how) continue;
    const get = (k) => w === 1 ? b[k] : w === 2 ? b[k] | b[k + 1] << 8 : b[k] | b[k + 1] << 8 | b[k + 2] << 16 | b[k + 3] << 24;
    const step = cols * w; let top = 0;
    for (let k = at, end = at + step * rows; k < end; k += w) {
      const z = get(k), d = (z >>> 1) ^ -(z & 1); let v = d;
      if (how === 1) { if (k >= at + step) v += get(k - step); } else { v = top - d; if (w === 2) v &= 0xffff; if (v >= top) top = v + 1; }
      b[k] = v; if (w > 1) b[k + 1] = v >> 8; if (w > 2) { b[k + 2] = v >> 16; b[k + 3] = v >> 24; }
    }
  }
  const fill = (x) => { for (const k of Object.keys(x)) { const v = x[k]; if (typeof v === 'string') { if (/^@[pb]\d+$/.test(v)) x[k] = (v[1] === 'p' ? pics : bins)[+v.slice(2)]; } else if (v && typeof v === 'object') fill(v); } };
  fill(H.P); return H.P;
}
const isPacked = (buf) => buf.byteLength > 8 && new DataView(buf).getUint32(0) === 0x4c465031; // 'LFP1'

const SRC = `const KEYS = new Set(${JSON.stringify(KEYS)}); const unb64 = ${unb64};
const pictureOf = ${pictureOf}, openPacked = ${openPacked}, isPacked = ${isPacked};
onmessage = async ({ data: { id, buf } }) => {
  try {
    const P = isPacked(buf) ? await openPacked(buf) : JSON.parse(new TextDecoder().decode(buf)), give = [];
    const walk = (o) => { for (const k of Object.keys(o)) {
      const v = o[k];
      if (v instanceof Uint8Array) { if (!give.includes(v.buffer)) give.push(v.buffer); continue; }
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
// a pack by its address (assets/next/<pack>.json) -> the pack. Throws where there is none: '404 <address>'
export async function fetchPack(url) {
  const at = typeof window !== 'undefined' && window.LF_PACKED ? String(url).replace(/\.json$/, '.pack') : url;
  const res = await fetch(at); if (!res.ok) throw new Error(res.status + ' ' + at);
  return unpack(res);
}
// the response of a pack's fetch -> the pack
const here = (buf) => isPacked(buf) ? openPacked(buf) : JSON.parse(new TextDecoder().decode(buf)); // (without a worker)
export async function unpack(res) {
  if (typeof Worker === 'undefined') return here(await res.arrayBuffer());
  clearTimeout(rest); using++; let w = null, r;
  try {
    let buf; [w, buf] = await Promise.all([worker || (worker = start()), res.arrayBuffer()]);
    if (!w) return await here(buf);
    r = await new Promise(ok => { const id = ++ids; asked.set(id, ok); w.postMessage({ id, buf }, [buf]); });
  } finally { // the worker rests once no pack needs it (it sits on the last pack's memory). One still downloading does: on a slow line that takes longer than these 20 s
    using--; clearTimeout(rest); if (w && !using) rest = setTimeout(() => { worker = null; w.terminate(); }, 20000);
  }
  if (r.err) throw new Error(r.err);
  return r.P;
}

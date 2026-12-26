// Lanefront "next" renderer: the worker that cuts the buildings ahead of time (cutter.js), started by breakup.js. One building in, its pieces out
import { kitOf } from './cutter.js';
onmessage = ({ data: { id, job } }) => {
  try { const g = kitOf(job); let r; do r = g.next(); while (!r.done); const { R } = r.value; postMessage({ id, got: r.value }, [R.pos, R.nor, R.uv, R.vcol, R.rig, R.index].filter(Boolean).map(a => a.buffer)); }
  catch (e) { postMessage({ id, err: String(e && e.stack || e) }); }
};

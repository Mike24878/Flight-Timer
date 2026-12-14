// Flattens recorded airport conditions (JSON lines from /api/conditions) into wip/model/data/conditions.csv.gz.
// Usage: node wip/model/make_conditions.mjs <cond.jsonl> [more.jsonl ...]
// One row per poll of one airport. Join to sweeps by airport code and time: use the latest row with t <= the sweep time
// (and not older than ~1 h). Give the model these columns for EVERY candidate airport, never only for the true destination:
// conditions picked by the label would leak the answer.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const files = process.argv.slice(2);
if (!files.length) { console.error('usage: make_conditions.mjs <cond.jsonl> ...'); process.exit(1); }
const cols = ['t', 'code', 'icao', 'metar_age_min', 'cat', 'ceil_ft', 'vis_sm', 'wind_dir', 'wind_kt', 'gust_kt', 'temp_c', 'wx',
  'gs', 'gdp', 'gdp_avg_min', 'gdp_max_min', 'dep_delay', 'dep_min', 'dep_max', 'arr_delay_avg_min', 'closed', 'n_programs', 'err'];
const csv = v => v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
const out = [cols.join(',')];
let n = 0, bad = 0;
for (const f of files) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  let j; try { j = JSON.parse(line); } catch { bad++; continue; }
  const m = j.metar || {}, nas = j.nas || {}, items = Array.isArray(nas.items) ? nas.items : [];
  const k = x => items.find(i => i.kind === x);
  const gdp = k('gdp'), dep = k('dep');
  const r = {
    t: j.t || j.at, code: j.code, icao: j.icao,
    metar_age_min: m.obs ? Math.round((j.t - m.obs) / 6e4) : null,
    cat: m.cat, ceil_ft: m.ceil, vis_sm: m.vis, wind_dir: m.wdir, wind_kt: m.wspd, gust_kt: m.wgst, temp_c: m.temp, wx: m.wx,
    gs: j.nas ? +!!k('gs') : null, gdp: j.nas ? +!!gdp : null, gdp_avg_min: gdp && gdp.avg, gdp_max_min: gdp && gdp.max,
    dep_delay: j.nas ? +!!dep : null, dep_min: dep && dep.min, dep_max: dep && dep.max,
    arr_delay_avg_min: nas.arrDelay && nas.arrDelay.avg, closed: j.nas ? +!!k('closed') : null, n_programs: j.nas ? items.length : null,
    err: (j.err || []).join('; '),
  };
  out.push(cols.map(c => csv(r[c])).join(','));n++;
}
const dst = path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'conditions.csv.gz');
fs.writeFileSync(dst, zlib.gzipSync(out.join('\n') + '\n'));
console.log(`${n} rows (${bad} unreadable lines) -> ${dst}`);
